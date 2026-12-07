import { expect, test } from 'bun:test';
import { BoundedEventChannel } from '@/server/lilka/messages/domain/services/bounded-event-channel';
import { ConversationLiveWindow } from '@/server/lilka/messages/domain/services/conversation-live-window';
import { JournalPartBuffer } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import { boundedJsonByteLength } from '@/server/shared/helpers/bounded-json-byte-length';
import { desktopStreamBudget, StreamRunRetention, streamResourceSnapshot } from '@/server/shared/helpers/http/stream-resource-budget';

test('exact DTO encoding size preserves Unicode, escapes, codecs, class data, aliases and JSON omission', () => {
  class Data {
    text = 'π🙂漢字';
    optional = undefined;
  }
  const shared = { value: 'repeated' };
  const sparse = Array(3);
  sparse[1] = 'x';
  const inherited = Object.create(Array.prototype);
  inherited[0] = 'inherited';
  const array = Array(2);
  Object.setPrototypeOf(array, inherited);
  const values = [
    null,
    true,
    false,
    0,
    -0,
    1e100,
    NaN,
    Infinity,
    '\0\b\t\n\f\r"\\π🙂漢字\ud800\udfff',
    {},
    [],
    sparse,
    array,
    new Data(),
    { shared, a: shared, n: undefined, f: () => {}, s: Symbol() },
    new Date(0),
    new Date(NaN),
    new Date('+010000-01-01T00:00:00Z'),
    Buffer.alloc(0),
    Buffer.from([0, 9, 10, 99, 100, 255]),
    new Number(3),
    new Boolean(false),
    new String('x'),
  ];
  for (const value of values) {
    const bytes = Buffer.byteLength(JSON.stringify(value));
    expect(boundedJsonByteLength(value)).toBe(bytes);
    expect(boundedJsonByteLength(value, bytes)).toBe(bytes);
    if (bytes) expect(boundedJsonByteLength(value, bytes - 1)).toBe(bytes);
  }
  expect(boundedJsonByteLength(Array(200000).fill(0))).toBe(400001);
});
test('accessors and custom codecs never execute; shape/overflow is explicit without serializing', () => {
  let invoked = 0;
  const accessor = Object.defineProperty({}, 'payload', {
    enumerable: true,
    get() {
      invoked++;
      throw Error('EXECUTED');
    },
  });
  const codec = {
    toJSON() {
      invoked++;
      return 'expanded';
    },
  };
  const prototype = Object.create(Array.prototype);
  Object.defineProperty(prototype, '0', {
    get() {
      invoked++;
      return 'bad';
    },
  });
  const sparse = Array(1);
  Object.setPrototypeOf(sparse, prototype);
  const date = new Date();
  Object.defineProperty(date, 'toISOString', {
    value() {
      invoked++;
      return 'expanded';
    },
  });
  const proxy = new Proxy(
    {},
    {
      ownKeys() {
        invoked++;
        return [];
      },
      getPrototypeOf() {
        invoked++;
        return Object.prototype;
      },
    },
  );
  const protoProxy = Object.create(proxy);
  for (const value of [accessor, codec, sparse, date, proxy, protoProxy]) expect(() => boundedJsonByteLength(value)).toThrow();
  expect(invoked).toBe(0);
  expect(() => boundedJsonByteLength(Object.fromEntries(Array.from({ length: 1100 }, (_, i) => [String(i), undefined])), 2)).toThrow('node count');
  const cycle: any = {};
  cycle.self = cycle;
  expect(() => boundedJsonByteLength(cycle)).toThrow('Cyclic');
  expect(() => boundedJsonByteLength(1n)).toThrow('BigInt');
  expect(() => boundedJsonByteLength(Object(1n))).toThrow('BigInt');
  class CustomNumber extends Number {
    valueOf() {
      invoked++;
      return 123;
    }
  }
  expect(() => boundedJsonByteLength(new CustomNumber(1))).toThrow('boxed');
  expect(invoked).toBe(0);
  let deep: unknown = {};
  for (let i = 0; i < 66; i++) deep = { deep };
  expect(() => boundedJsonByteLength(deep)).toThrow('depth');
  const original = JSON.stringify;
  JSON.stringify = (() => {
    throw Error('ENCODER_MUST_NOT_RUN');
  }) as typeof JSON.stringify;
  try {
    expect(boundedJsonByteLength({ output: 'x'.repeat(1000000) }, 65536)).toBe(65537);
  } finally {
    JSON.stringify = original;
  }
});
test('channel, window, transcript and journal reject oversize before any JSON encoding and preserve credits', async () => {
  const before = streamResourceSnapshot().aggregate.usedBytes;
  const original = JSON.stringify;
  let encodes = 0;
  JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
    encodes++;
    return original(...args);
  }) as typeof JSON.stringify;
  const channel = new BoundedEventChannel({ maxBytes: 1024 }),
    retention = new StreamRunRetention(),
    window = new ConversationLiveWindow(1024);
  const journal = new JournalPartBuffer(
    {
      appendPartBatch: async () => {
        throw Error('NO_WRITE_EXPECTED');
      },
    } as never,
    'e',
    'c',
  );
  try {
    await expect(channel.push({ output: 'x'.repeat(4096) })).rejects.toThrow('Channel event exceeds');
    expect(() => window.push('r', [], { type: 'text-delta', text: 'x'.repeat(4096) })).toThrow('bounded window');
    expect(() => retention.retain({ output: 'x'.repeat(3 * 1024 * 1024) })).toThrow('Run transcript retention');
    await expect(journal.append({ type: 'tool-result', toolCallId: 'large', output: 'x'.repeat(128 * 1024) })).rejects.toThrow('Journal part exceeds');
    expect(encodes).toBe(0);
    expect(streamResourceSnapshot().aggregate.usedBytes).toBe(before);
  } finally {
    JSON.stringify = original;
    channel.cancel();
    retention.clear();
    await journal.settleFailure(new Error('cleanup'));
  }
});

test('unchanged exact channel cap accepts boundary and rejects one encoded byte more', async () => {
  const value = { text: 'π🙂\n' },
    exact = Buffer.byteLength(JSON.stringify(value)) * 2 + 256;
  const channel = new BoundedEventChannel({ maxBytes: exact });
  await channel.push(value);
  expect(channel.snapshot().queuedBytes).toBe(exact);
  channel.cancel();
  const small = new BoundedEventChannel({ maxBytes: exact - 1 });
  await expect(small.push(value)).rejects.toThrow('Channel event exceeds');
  expect(small.snapshot().queuedBytes).toBe(0);
  small.cancel();
});
test('reasoning coalescence preserves split surrogate JSON length and owns the joined batch until writer settles', async () => {
  const before = streamResourceSnapshot().aggregate.usedBytes;
  let parts: any[] = [];
  const journal = new JournalPartBuffer(
    {
      appendPartBatch: async (batch: any) => {
        parts = batch.parts;
      },
    } as never,
    'surrogate-execution',
    'surrogate-call',
  );
  try {
    await journal.append({ type: 'reasoning-delta', text: 'A\ud800' });
    await journal.append({ type: 'reasoning-delta', text: '\udc00B' });
    await journal.flush();
    expect(parts).toHaveLength(1);
    expect(parts[0].payload.text).toBe('A𐀀B');
    expect(streamResourceSnapshot().aggregate.usedBytes).toBe(before);
  } finally {
    await journal.settleFailure(new Error('cleanup'));
  }
});

test('global pressure rejects plain DTO admission without encoding or leaked replacement credits', async () => {
  const baseline = streamResourceSnapshot().aggregate.usedBytes;
  const release = desktopStreamBudget.reserve(desktopStreamBudget.maxBytes - baseline - 64);
  const filled = streamResourceSnapshot().aggregate.usedBytes,
    original = JSON.stringify;
  let encodes = 0;
  JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
    encodes++;
    return original(...args);
  }) as typeof JSON.stringify;
  const channel = new BoundedEventChannel(),
    retention = new StreamRunRetention();
  const journal = new JournalPartBuffer(
    {
      appendPartBatch: async () => {
        throw Error('UNEXPECTED_WRITE');
      },
    } as never,
    'full-execution',
    'full-call',
  );
  try {
    await expect(channel.push({ text: 'small valid DTO' })).rejects.toThrow('budget exceeded');
    expect(() => retention.retain({ text: 'small valid DTO' })).toThrow('budget exceeded');
    await expect(journal.append({ type: 'reasoning-delta', text: 'small valid DTO' })).rejects.toThrow('budget exceeded');
    expect(encodes).toBe(0);
    expect(streamResourceSnapshot().aggregate.usedBytes).toBe(filled);
  } finally {
    JSON.stringify = original;
    channel.cancel();
    retention.clear();
    await journal.settleFailure(new Error('cleanup'));
    release();
  }
  expect(streamResourceSnapshot().aggregate.usedBytes).toBe(baseline);
});

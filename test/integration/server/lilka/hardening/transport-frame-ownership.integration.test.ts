import { describe, expect, test } from 'bun:test';
import { frameLedger, wrapTransportTransformer } from '@/server/shared/helpers/http/http-frame-ledger';
import { desktopStreamBudget, replayStreamBudget, reserveStreamBytes, StreamResourceBudget } from '@/server/shared/helpers/http/stream-resource-budget';
import { transportOwnerUsage } from '@/server/shared/helpers/http/transport-budget-state';
import {
  associatePayload,
  jsonEncodingAllowance,
  payloadOwnedBy,
  TransportOwner,
  takePayloadOwner,
  transportSnapshot,
} from '@/server/shared/helpers/http/transport-owner';

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

describe('TransportOwner budget and preflight contracts', () => {
  test('page lease transfers without a gap and remains until handler AND transport settle', () => {
    const before = desktopStreamBudget.snapshot().usedBytes;
    const owner = new TransportOwner();
    const pageRelease = reserveStreamBytes(replayStreamBudget, 526336);
    owner.accept({ events: [{ text: 'prefix'.repeat(10000) }] }, pageRelease);
    owner.transportEnded();
    expect(desktopStreamBudget.snapshot().usedBytes).toBeGreaterThan(before);
    expect(replayStreamBudget.snapshot().usedBytes).toBeGreaterThanOrEqual(526336);
    owner.handlerSettled();
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
    expect(transportSnapshot().owners).toBe(0);
  });

  test('disconnect does not release retained page until actual late operation settles', async () => {
    const before = desktopStreamBudget.snapshot().usedBytes;
    const owner = new TransportOwner(),
      held = gate();
    const pending = owner.operation(async () => {
      const release = reserveStreamBytes(replayStreamBudget, 526336);
      try {
        await held.promise;
        owner.assertOpen();
      } finally {
        release();
      }
    });
    owner.transportEnded();
    owner.handlerSettled();
    expect(desktopStreamBudget.snapshot().usedBytes).toBeGreaterThan(before);
    held.release();
    await expect(pending).rejects.toThrow('TRANSPORT_CLOSED');
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
  });

  test('global capacity failure happens before encoding or ownership transfer; caller retains its original lease', () => {
    const before = desktopStreamBudget.snapshot().usedBytes;
    const owner = new TransportOwner();
    const pageRelease = reserveStreamBytes(replayStreamBudget, 526336);
    const fill = desktopStreamBudget.reserve(desktopStreamBudget.maxBytes - desktopStreamBudget.snapshot().usedBytes - 1024);
    try {
      frameLedger(owner).boundedPayload = true;
      expect(() => frameLedger(owner).beginEncoding({ text: 'page' })).toThrow();
      expect(replayStreamBudget.snapshot().usedBytes).toBeGreaterThanOrEqual(526336);
    } finally {
      fill();
      pageRelease();
      owner.transportEnded();
      owner.handlerSettled();
    }
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
  });

  test('encoding preflight never invokes getters/toJSON and bounds cycles without stringify', () => {
    const before = desktopStreamBudget.snapshot().usedBytes;
    let invoked = 0;
    const value = Object.defineProperty({}, 'secret', {
      enumerable: true,
      get() {
        invoked++;
        return 'expanded';
      },
    });
    expect(() => jsonEncodingAllowance(value)).toThrow('Accessor');
    const cyclic: { child?: unknown } = {};
    cyclic.child = cyclic;
    expect(() => jsonEncodingAllowance(cyclic)).toThrow();
    expect(invoked).toBe(0);
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
  });

  test('simultaneous stage reservations use REAL aggregate, not an override budget', () => {
    const before = desktopStreamBudget.snapshot().usedBytes;
    const foreignStage = new StreamResourceBudget(32 * 1024 * 1024);
    const fill = reserveStreamBytes(foreignStage, desktopStreamBudget.maxBytes - before - 4095);
    try {
      expect(() => new TransportOwner()).toThrow();
    } finally {
      fill();
    }
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
    expect(transportSnapshot().owners).toBe(0);
  });

  test('observer reports current owner only while aggregate remains truthful, no subtraction of other live owners', () => {
    const before = desktopStreamBudget.snapshot().usedBytes;
    const first = new TransportOwner(),
      second = new TransportOwner();
    const observer = first.run(() => first.observerSnapshot());
    if (!observer) throw Error('MISSING_OBSERVER');
    expect(observer.reservedBytesAtSnapshot).toBe(4096);
    expect(observer.stage).toBe('transport');
    expect(desktopStreamBudget.snapshot().usedBytes - before).toBe(8192);
    first.transportEnded();
    first.handlerSettled();
    second.transportEnded();
    second.handlerSettled();
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
  });

  test('tiny preflight fits real remaining 1KiB, scratch grows by depth instead of fixed 4MiB', () => {
    const baseline = desktopStreamBudget.snapshot().usedBytes;
    const fill = desktopStreamBudget.reserve(desktopStreamBudget.maxBytes - baseline - 1024);
    try {
      expect(jsonEncodingAllowance({ ok: true })).toBeGreaterThan(0);
    } finally {
      fill();
    }
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
  });

  test('sparse array holes are bounded before stringify; class/Date/Buffer/Map/Set default JSON compatibility remains', () => {
    const baseline = desktopStreamBudget.snapshot().usedBytes;
    expect(() => jsonEncodingAllowance(new Array(0xffffffff))).toThrow('sparse array');
    class Entity {
      id = 'fixture';
    }
    for (const value of [new Entity(), new Date(0), Buffer.from('bounded'), new Map([['ignored-by-default-json', 1]]), new Set([1])]) {
      expect(jsonEncodingAllowance(value)).toBeGreaterThan(0);
    }
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
  });

  test('batch observer is explicitly unavailable; isolated observer never discounts a second owner', () => {
    const first = new TransportOwner(),
      second = new TransportOwner();
    try {
      expect(transportOwnerUsage(first.ownerId).activeResultOwners).toBe(1);
      expect(transportOwnerUsage('foreign-not-an-owner').activeResultOwners).toBe(2);
      first.disallowObserver();
      expect(first.observerSnapshot()).toBeNull();
      expect(transportOwnerUsage().activeResultOwners).toBe(2);
    } finally {
      first.transportEnded();
      first.handlerSettled();
      second.transportEnded();
      second.handlerSettled();
    }
  });

  test('retired FIFO payload owner cleanup cannot erase a later cached-object association', () => {
    const cached = { text: 'same-cache' },
      first = new TransportOwner('ws'),
      second = new TransportOwner('ws');
    try {
      associatePayload(cached, first);
      expect(takePayloadOwner(cached)).toBe(first);
      associatePayload(cached, second);
      first.transportEnded();
      first.handlerSettled();
      expect(payloadOwnedBy(cached, second)).toBe(true);
      expect(takePayloadOwner(cached)).toBe(second);
    } finally {
      first.transportEnded();
      first.handlerSettled();
      second.transportEnded();
      second.handlerSettled();
    }
  });
});

describe('HTTP frame ledger SSE and JSONL ownership contracts', () => {
  function ledgerFixture(kind: 'sse' | 'jsonl') {
    const owner = new TransportOwner(),
      ledger = frameLedger(owner);
    ledger.kind = kind;
    return { owner, ledger };
  }

  test('SSE connected/ping/return + triple-newline do not steal payload lease; last write ack settles exactly one source+encoding', () => {
    const baseline = desktopStreamBudget.snapshot().usedBytes;
    const { owner, ledger } = ledgerFixture('sse');
    try {
      ledger.captureStreamValue({ text: 'canonical' });
      ledger.beginEncoding({ text: 'canonical' }).commit();
      const held = transportSnapshot().usedBytes;
      expect(ledger.acceptWrite('event: connected\ndata: {}\n\n\n')).toHaveLength(0);
      expect(ledger.acceptWrite('event: ping\ndata: \n\n\n')).toHaveLength(0);
      const first = ledger.acceptWrite('data: {"text":"cano');
      expect(first).toHaveLength(0);
      const last = ledger.acceptWrite('nical"}\n\n\n');
      expect(last).toHaveLength(1);
      expect(transportSnapshot().usedBytes).toBe(held);
      last[0]!.release();
      expect(transportSnapshot().usedBytes).toBeLessThan(held);
      expect(ledger.acceptWrite('event: return\ndata: \n\n\n')).toHaveLength(0);
    } finally {
      owner.transportEnded();
      owner.handlerSettled();
    }
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
  });

  test('serialized-error frame owns encoded error and malformed frame fails closed without losing owner cleanup', () => {
    const baseline = desktopStreamBudget.snapshot().usedBytes;
    const { owner, ledger } = ledgerFixture('sse');
    try {
      ledger.beginEncoding({ code: 'FAIL' }).commit();
      const leases = ledger.acceptWrite('event: serialized-error\ndata: {"code":"FAIL"}\n\n\n');
      expect(leases).toHaveLength(1);
      leases[0]!.release();
      expect(() => ledger.acceptWrite('data: "unowned"\n\n')).toThrow('UNOWNED_SSE_FRAME');
    } finally {
      owner.transportEnded();
      owner.handlerSettled();
    }
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
  });

  test('JSONL framing distinguishes escaped newline from actual frame delimiter; heartbeat whitespace has no payload lease', () => {
    const baseline = desktopStreamBudget.snapshot().usedBytes;
    const { owner, ledger } = ledgerFixture('jsonl');
    try {
      ledger.beginEncoding({ text: 'a\nb' }).commit();
      expect(ledger.acceptWrite(' ')).toHaveLength(0);
      expect(ledger.acceptWrite('{"text":"a\\nb"}')).toHaveLength(0);
      const leases = ledger.acceptWrite('\n');
      expect(leases).toHaveLength(1);
      leases[0]!.release();
    } finally {
      owner.transportEnded();
      owner.handlerSettled();
    }
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
  });

  test('existing input/output transformer delegates with its original this and error semantics', () => {
    const calls: string[] = [];
    const input = {
      serialize(value: unknown) {
        calls.push('inputS');
        return value;
      },
      deserialize(value: unknown) {
        calls.push('inputD');
        return value;
      },
    };
    const output = {
      serialize(value: unknown) {
        calls.push('outputS');
        return value;
      },
      deserialize(value: unknown) {
        calls.push('outputD');
        return value;
      },
    };
    const wrapped = wrapTransportTransformer({ input, output });
    expect(wrapped.input).toBe(input);
    wrapped.input.deserialize('input');
    wrapped.output.serialize('output');
    wrapped.output.deserialize('response');
    expect(calls).toEqual(['inputD', 'outputS', 'outputD']);
  });
});

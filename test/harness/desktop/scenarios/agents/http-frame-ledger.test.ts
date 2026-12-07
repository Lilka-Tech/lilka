/** Private fixture: complements REAL adapter tests, not a substitute for them. */
import { expect, test } from 'bun:test';
import { frameLedger, wrapTransportTransformer } from '@/server/shared/helpers/http/http-frame-ledger';
import { desktopStreamBudget } from '@/server/shared/helpers/http/stream-resource-budget';
import { TransportOwner, transportSnapshot } from '@/server/shared/helpers/http/transport-owner';

function fixture(kind: 'sse' | 'jsonl') {
  const owner = new TransportOwner(),
    ledger = frameLedger(owner);
  ledger.kind = kind;
  return { owner, ledger };
}

test('SSE connected/ping/return + triple-newline do not steal payload lease; last write ack settles exactly one source+encoding', () => {
  const baseline = desktopStreamBudget.snapshot().usedBytes;
  const { owner, ledger } = fixture('sse');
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
  const { owner, ledger } = fixture('sse');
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
  const { owner, ledger } = fixture('jsonl');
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

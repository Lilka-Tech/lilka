/** Private fixture. Not executed. Intended destination: test/harness/desktop/scenarios/agents/transport-owner.test.ts */
import { expect, test } from 'bun:test';
import { frameLedger } from '@/server/shared/helpers/http/http-frame-ledger';
import { desktopStreamBudget, replayStreamBudget, reserveStreamBytes, StreamResourceBudget } from '@/server/shared/helpers/http/stream-resource-budget';
import { jsonEncodingAllowance, TransportOwner, transportSnapshot } from '@/server/shared/helpers/http/transport-owner';

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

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
    frameLedger(owner).boundedPayload = true; // explicit shared batch/replay transport policy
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

test('tiny preflight fits real remaining1KiB, scratch grows by depth instead of fixed4MiB', () => {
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

test('batch observer is explicitly unavailable; isolated observer never discounts a second owner', async () => {
  const { transportOwnerUsage } = await import('@/server/shared/helpers/http/transport-budget-state');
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

test('retired FIFO payload owner cleanup cannot erase a later cached-object association', async () => {
  const { associatePayload, takePayloadOwner, payloadOwnedBy } = await import('@/server/shared/helpers/http/transport-owner');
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

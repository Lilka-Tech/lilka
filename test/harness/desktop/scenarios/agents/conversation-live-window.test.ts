import { expect, test } from 'bun:test';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { ConversationLiveWindow } from '@/server/lilka/messages/domain/services/conversation-live-window';
import { streamResourceSnapshot } from '@/server/shared/helpers/http/stream-resource-budget';

test('A03 live ring bounds per-run bytes/events and shared aggregate across forty roots then releases ownership', () => {
  const before = streamResourceSnapshot(),
    ring = new ConversationLiveWindow(),
    arrays: any[][] = [];
  try {
    for (let run = 0; run < 40; run++) {
      const events: any[] = [];
      arrays.push(events);
      for (let index = 0; index < 1000; index++)
        ring.push(String(run), events, {
          type: 'text-delta',
          text: 'x'.repeat(1024) + index,
        } as any);
      const state = ring.boundary(String(run), events);
      expect(state.bytes).toBeLessThanOrEqual(256 * 1024);
      expect(state.events).toBeLessThanOrEqual(512);
      expect(state.baseEventIndex).toBeGreaterThan(0);
    }
    expect(ring.snapshot().usedBytes).toBeLessThanOrEqual(4 * 1024 * 1024);
    expect(streamResourceSnapshot().aggregate.usedBytes - before.aggregate.usedBytes).toBe(ring.snapshot().usedBytes - before.conversationLive.usedBytes);
  } finally {
    ring.clear();
  }
  expect(streamResourceSnapshot().aggregate.usedBytes).toBe(before.aggregate.usedBytes);
});
test('A03 slow conversation consumer has no EventEmitter payload queue; eviction is explicit, tail and terminal progress, charges release', async () => {
  const baseline = streamResourceSnapshot().aggregate.usedBytes;
  let done!: () => void;
  const hold = new Promise<void>((r) => (done = r));
  const rows = new Map<string, any>();
  const repo = {
    upsert: async (row: any) => rows.set(row.id, row),
    update: async (id: string, patch: any) => rows.set(id, { ...rows.get(id), ...patch }),
    findById: async (id: string) => rows.get(id),
    findActiveByConversationId: async () => null,
  };
  const service = new ConversationGenerationRunService(
    {
      async *execute() {
        yield { type: 'text-delta', text: 'first' };
        await hold;
        return 'done';
      },
    } as any,
    repo as any,
    { acquireGeneration() {}, releaseGeneration() {} } as any,
    { getPending: () => null, cancelPending() {} } as any,
    { debug() {}, info() {}, warn() {}, error() {} } as any,
  );
  try {
    const started = await service.start({
      conversationId: '10000000-0000-4000-8000-000000000001',
      agentId: '20000000-0000-4000-8000-000000000001',
      userPrompt: 'fixture',
    } as any);
    const iterator = service.subscribe(started.runId)[Symbol.asyncIterator]();
    expect((await iterator.next()).done).toBe(false);
    const run = (service as any).runs.get(started.runId);
    for (let index = 0; index < 10000; index++)
      (service as any).publishChunk(run, {
        type: 'text-delta',
        text: 'x'.repeat(1024) + index,
      });
    expect(run.events.length).toBeLessThanOrEqual(512);
    const gap = await iterator.next();
    expect((gap.value as any).type).toBe('stream-resync-required');
    expect((gap.value as any).presentationDeferred).toBe(true);
    done();
    await run.settlement;
    let lastIndex = -1;
    for (let i = 0; i < 513; i++) {
      const next = await iterator.next();
      if (next.done) break;
      expect((next.value as any).eventIndex).toBeGreaterThan(lastIndex);
      lastIndex = (next.value as any).eventIndex;
    }
    expect((await iterator.next()).done).toBe(true);
    expect((service as any).emitter.listenerCount((service as any).eventName(started.runId))).toBe(0);
  } finally {
    done();
    service.onModuleDestroy();
  }
  expect(streamResourceSnapshot().aggregate.usedBytes).toBe(baseline);
});
test('A03 event count and oversized events cannot silently advance the replay cursor', () => {
  const ring = new ConversationLiveWindow(1024, 2),
    events: any[] = [];
  try {
    ring.push('run', events, { type: 'text-delta', text: 'a' } as any);
    ring.push('run', events, { type: 'text-delta', text: 'b' } as any);
    ring.push('run', events, { type: 'text-delta', text: 'c' } as any);
    expect(ring.boundary('run', events)).toMatchObject({
      baseEventIndex: 1,
      nextEventIndex: 3,
      events: 2,
    });
    expect(() =>
      ring.push('run', events, {
        type: 'text-delta',
        text: 'x'.repeat(4096),
      } as any),
    ).toThrow('exceeds bounded window');
    expect(ring.boundary('run', events).nextEventIndex).toBe(3);
  } finally {
    ring.clear();
  }
});
test('A03 active subscription abort releases held event and wake listener without cancelling provider ownership', async () => {
  const baseline = streamResourceSnapshot().aggregate.usedBytes;
  let done!: () => void;
  const hold = new Promise<void>((r) => (done = r));
  const rows = new Map<string, any>();
  const service = new ConversationGenerationRunService(
    {
      async *execute() {
        yield { type: 'text-delta', text: 'first' };
        await hold;
        return 'done';
      },
    } as any,
    {
      upsert: async (row: any) => rows.set(row.id, row),
      update: async () => {},
      findActiveByConversationId: async () => null,
    } as any,
    { acquireGeneration() {}, releaseGeneration() {} } as any,
    { getPending: () => null, cancelPending() {} } as any,
    { debug() {}, info() {}, warn() {}, error() {} } as any,
  );
  try {
    const started = await service.start({
      conversationId: '10000000-0000-4000-8000-000000000003',
      agentId: '20000000-0000-4000-8000-000000000001',
      userPrompt: 'fixture',
    } as any);
    const abort = new AbortController(),
      iterator = service.subscribe(started.runId, abort.signal)[Symbol.asyncIterator]();
    await iterator.next();
    abort.abort();
    expect((await iterator.next()).done).toBe(true);
    expect((service as any).emitter.listenerCount((service as any).eventName(started.runId))).toBe(0);
    expect((service as any).runs.get(started.runId).controller.signal.aborted).toBe(false);
    done();
    await (service as any).runs.get(started.runId).settlement;
  } finally {
    done();
    service.onModuleDestroy();
  }
  expect(streamResourceSnapshot().aggregate.usedBytes).toBe(baseline);
});

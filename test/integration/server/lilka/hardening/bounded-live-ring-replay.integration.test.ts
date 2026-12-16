import { describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { BoundedEventChannel } from '@/server/lilka/messages/domain/services/bounded-event-channel';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { ConversationLiveWindow } from '@/server/lilka/messages/domain/services/conversation-live-window';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import { JournalPartBuffer } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import { desktopStreamBudget, StreamRunRetention, streamResourceSnapshot } from '@/server/shared/helpers/http/stream-resource-budget';
import type { UUID } from '@/server/shared/types/uuid';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('ConversationLiveWindow bounded ring replay', () => {
  test('live ring bounds per-run bytes/events and shared aggregate across forty roots then releases ownership', () => {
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

  test('slow conversation consumer has no EventEmitter payload queue; eviction is explicit, tail and terminal progress, charges release', async () => {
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

  test('event count and oversized events cannot silently advance the replay cursor', () => {
    const ring = new ConversationLiveWindow(1024, 2),
      events: any[] = [];
    try {
      ring.push('run', events, { type: 'text-delta', text: 'a' } as any);
      ring.push('run', events, { type: 'text-delta', text: 'b' } as any);
      ring.push('run', events, { type: 'text-delta', text: 'c' } as any);
      expect(ring.boundary('run', events)).toMatchObject({ baseEventIndex: 1, nextEventIndex: 3, events: 2 });
      expect(() => ring.push('run', events, { type: 'text-delta', text: 'x'.repeat(4096) } as any)).toThrow('exceeds bounded window');
      expect(ring.boundary('run', events).nextEventIndex).toBe(3);
    } finally {
      ring.clear();
    }
  });

  test('active subscription abort releases held event and wake listener without cancelling provider ownership', async () => {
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
});

describe('Cross-stage 32MiB aggregate stream budget enforcement', () => {
  test('default 32MiB aggregate binds simultaneous transcript, consumer, journal and dialogue owners without an override', async () => {
    const baseline = desktopStreamBudget.snapshot().usedBytes;
    expect(baseline).toBe(0);
    const retained: Array<{ owner: StreamRunRetention; payload: unknown }> = [];
    const channels: BoundedEventChannel<unknown>[] = [];
    const dialogue = new SubagentDialogueCoordinator();
    const runId = randomUUID() as UUID;
    let unblock!: () => void;
    const gate = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    let entered!: () => void;
    const writing = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const writes: unknown[] = [];
    const journal = new JournalPartBuffer(
      {
        appendPartBatch: async (batch: unknown) => {
          entered();
          await gate;
          writes.push(batch);
        },
      } as never,
      'crossstage-execution',
      'crossstage-call',
    );
    try {
      for (let index = 0; index < 4; index++) {
        const owner = new StreamRunRetention();
        const payload = { type: 'tool-result', toolCallId: `retained-${index}`, output: `${index}:` + 'r'.repeat(1450 * 1024) };
        owner.retain(payload);
        retained.push({ owner, payload });
      }
      for (let index = 0; index < 8; index++) {
        const channel = new BoundedEventChannel<unknown>();
        channels.push(channel);
        await channel.push({ type: 'tool-result', output: `${index}:` + 'c'.repeat(450 * 1024) });
      }
      dialogue.enqueueQuestion({ runId, subagentId: 'held-worker', depth: 1, question: 'q'.repeat(900 * 1024) });
      await journal.append({ type: 'tool-result', toolCallId: 'blocked-writer', toolName: 'fixture', output: 'j'.repeat(48 * 1024) });
      await writing;
      const active = streamResourceSnapshot();
      expect(active.aggregate.maxBytes).toBe(32 * 1024 * 1024);
      expect(active.runRetention.usedBytes).toBeGreaterThan(22 * 1024 * 1024);
      expect(active.channels.usedBytes).toBeGreaterThan(3 * 1024 * 1024);
      expect(active.dialogue.usedBytes).toBeGreaterThan(1024 * 1024);
      expect(active.journal.usedBytes).toBeGreaterThan(0);
      expect(active.aggregate.usedBytes).toBe(active.runRetention.usedBytes + active.channels.usedBytes + active.dialogue.usedBytes + active.journal.usedBytes);
      expect(() => retained[0].owner.retain({ extra: 'x'.repeat(256 * 1024) })).toThrow('Stream retained-byte budget exceeded');
      expect(desktopStreamBudget.snapshot().usedBytes).toBe(active.aggregate.usedBytes);
      const heldJournal = active.journal.usedBytes;
      journal.cancel(new Error('cancel while writer owns batch'));
      for (const channel of channels) channel.cancel();
      dialogue.cancelAll(runId);
      for (const item of retained) item.owner.clear();
      retained.length = 0;
      await tick();
      expect(streamResourceSnapshot().aggregate.usedBytes).toBe(heldJournal);
      let settled = false;
      const settlement = journal.settleFailure(new Error('cancelled')).then(() => {
        settled = true;
      });
      await tick();
      expect(settled).toBe(false);
      unblock();
      await settlement;
      expect(writes).toHaveLength(1);
      expect(streamResourceSnapshot().aggregate.usedBytes).toBe(baseline);
      expect(desktopStreamBudget.snapshot().peakBytes).toBeLessThanOrEqual(32 * 1024 * 1024);
    } finally {
      unblock();
      await journal.settleFailure(new Error('fixture cleanup'));
      for (const channel of channels) channel.cancel();
      dialogue.cancelAll(runId);
      for (const item of retained) item.owner.clear();
      await dialogue.onModuleDestroy();
    }
  });
});

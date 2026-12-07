import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { BoundedEventChannel } from '@/server/lilka/messages/domain/services/bounded-event-channel';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import { JournalPartBuffer } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import { desktopStreamBudget, StreamRunRetention, streamResourceSnapshot } from '@/server/shared/helpers/http/stream-resource-budget';
import type { UUID } from '@/server/shared/types/uuid';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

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
      // Keep the actual charged object alive, not just a synthetic reservation.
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
    // This owner's own 8MiB cap has space, but the real shared aggregate does not.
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
    // Cancellation does not release a batch still owned by an actual writer.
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

import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import { desktopStreamBudget, dialogueResourceSnapshot } from '@/server/shared/helpers/http/stream-resource-budget';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('1024 durable pending dialogue owners cancel under a blocked SQLite writer, persist exactly once and reclaim only after commit', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({
    type: 'sqlite',
    database: join(process.env.LILKA_DATA_DIR, `dialogue-1024-${randomUUID()}.sqlite`),
    entities: [],
  }).initialize();
  const coordinator = new SubagentDialogueCoordinator(db);
  const baseline = desktopStreamBudget.snapshot().usedBytes;
  const ids: UUID[] = [];
  const pending: Array<{ questionId: string; promise: Promise<unknown> }> = [];
  let unblock!: () => void;
  const gate = new Promise<void>((resolve) => {
    unblock = resolve;
  });
  let entered!: () => void;
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let writer: Promise<unknown> | undefined;
  try {
    await coordinator.onModuleInit();
    writer = runSerializedTransaction(db, async () => {
      entered();
      await gate;
    });
    await ready;
    for (let index = 0; index < 1024; index++) {
      const runId = randomUUID() as UUID;
      ids.push(runId);
      pending.push(coordinator.enqueueQuestion({ runId, subagentId: `worker-${index}`, depth: 1, question: `q-${index}-á😀` }));
    }
    expect(dialogueResourceSnapshot().liveScopes).toBe(1024);
    expect(dialogueResourceSnapshot().liveQuestions).toBe(1024);
    expect(() => coordinator.enqueueQuestion({ runId: randomUUID() as UUID, subagentId: 'overflow', depth: 1, question: '?' })).toThrow();
    for (const id of ids) coordinator.cancelAll(id, 'fixture-1024-cancel');
    const held = dialogueResourceSnapshot();
    expect(held.liveScopes).toBe(1024);
    expect(held.usedBytes).toBeGreaterThan(0);
    await tick();
    expect(dialogueResourceSnapshot()).toEqual(held);
    let finished = false;
    const outcomes = Promise.all(pending.map((item) => item.promise)).then((value) => {
      finished = true;
      return value;
    });
    await tick();
    expect(finished).toBe(false);
    unblock();
    await writer;
    const values = await outcomes;
    expect(values.every((value: any) => value.status === 'cancelled' && value.reason === 'fixture-1024-cancel')).toBe(true);
    await Promise.all(ids.map((id) => coordinator.flushDialogue(id)));
    await tick();
    const [counts] = await db.query(
      "SELECT COUNT(*) AS total,COUNT(DISTINCT questionId) AS uniqueIds,SUM(state='cancelled') AS cancelled,SUM(state='pending') AS pending FROM subagent_dialogue_record",
    );
    expect(counts).toEqual({ total: 1024, uniqueIds: 1024, cancelled: 1024, pending: 0 });
    const rows = await db.query('SELECT questionId FROM subagent_dialogue_record ORDER BY questionId');
    expect(rows.map((row: any) => row.questionId)).toEqual(pending.map((item) => item.questionId).sort());
    expect(dialogueResourceSnapshot().usedBytes).toBe(0);
    expect(dialogueResourceSnapshot().liveScopes).toBe(0);
    expect(dialogueResourceSnapshot().liveQuestions).toBe(0);
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
  } finally {
    unblock();
    await writer;
    for (const id of ids) coordinator.cancelAll(id);
    await coordinator.onModuleDestroy();
    await db.destroy();
  }
}, 60000);

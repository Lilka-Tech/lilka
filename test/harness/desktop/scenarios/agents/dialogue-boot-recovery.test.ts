import { afterEach, expect, test } from 'bun:test';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import type { UUID } from '@/server/shared/types/uuid';

async function fixture() {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const filename = join(process.env.LILKA_DATA_DIR, `dialogue-boot-${randomUUID()}.sqlite`);
  const open = () => new DataSource({ type: 'sqlite', database: filename, entities: [] }).initialize();
  const db = await open();
  await db.query('CREATE TABLE subagent_dialogue_record(questionId TEXT PRIMARY KEY,runId TEXT,subagentId TEXT,state TEXT,payload TEXT,outcome TEXT)');
  return { db, open };
}
const interrupted = { status: 'cancelled', reason: 'interrupted_restart' };

test('boot persists cancellation for arbitrary team IDs without hydrating payloads; terminals immutable and live peers do not sweep', async () => {
  const f = await fixture();
  try {
    const payload = 'deliberately non-JSON legacy payload';
    await f.db.query("INSERT INTO subagent_dialogue_record VALUES('old','team-not-conversation','worker','pending',?,NULL)", [payload]);
    for (const [id, state, outcome] of [
      ['answer', 'answered', '{"status":"answered","answer":"A"}'],
      ['cancel', 'cancelled', '{"status":"cancelled","reason":"user"}'],
      ['error', 'error', '{"status":"error","error":"E"}'],
    ]) {
      await f.db.query('INSERT INTO subagent_dialogue_record VALUES(?,?,?,?,?,?)', [id, 'legacy', 'w', state, payload, outcome]);
    }
    const before = await f.db.query("SELECT * FROM subagent_dialogue_record WHERE questionId<>'old' ORDER BY questionId");
    const coordinator = newCoordinator(f.db);
    await Promise.all([coordinator.onModuleInit(), newCoordinator(f.db).onModuleInit()]);
    expect((await f.db.query("SELECT state,outcome,payload FROM subagent_dialogue_record WHERE questionId='old'"))[0]).toEqual({
      state: 'cancelled',
      outcome: JSON.stringify(interrupted),
      payload,
    });
    expect(await f.db.query("SELECT * FROM subagent_dialogue_record WHERE questionId<>'old' ORDER BY questionId")).toEqual(before);
    expect(Buffer.byteLength(JSON.stringify(interrupted))).toBeLessThanOrEqual(128);
    const runId = randomUUID() as UUID;
    const pending = coordinator.enqueueQuestion({ runId, subagentId: 'worker', depth: 1, question: 'live' });
    await coordinator.flushDialogue(runId);
    const peer = newCoordinator(f.db);
    await peer.onModuleInit();
    expect((await peer.readDurableDialogue(runId))[0].outcome).toBeNull();
    expect((await f.db.query('SELECT state FROM subagent_dialogue_record WHERE questionId=?', [pending.questionId]))[0].state).toBe('pending');
    coordinator.cancelAll(runId);
    expect((await pending.promise).status).toBe('cancelled');
  } finally {
    await f.db.destroy();
  }
});

test('actual same-DataSource reopen and fresh DataSource recover before a new durable question insertion', async () => {
  const f = await fixture();
  let db = f.db;
  try {
    for (const fresh of [false, true]) {
      const coordinator = newCoordinator(db);
      const runId = randomUUID() as UUID;
      const old = coordinator.enqueueQuestion({ runId, subagentId: 'w', depth: 1, question: 'old' });
      await coordinator.flushDialogue(runId);
      await db.destroy();
      db = fresh ? await f.open() : await db.initialize();
      const current = newCoordinator(db);
      const added = current.enqueueQuestion({ runId, subagentId: 'w2', depth: 1, question: 'new' });
      await current.flushDialogue(runId);
      const rows = await current.readDurableDialogue(runId);
      expect(rows.find((row) => row.question.questionId === old.questionId)?.outcome).toEqual(interrupted);
      expect(rows.find((row) => row.question.questionId === added.questionId)?.outcome).toBeNull();
      current.cancelAll(runId);
      await added.promise;
    }
  } finally {
    await db.destroy();
  }
});

test('failed boot transaction is atomic and cached fail-closed for new question persistence', async () => {
  const f = await fixture();
  try {
    await f.db.query("INSERT INTO subagent_dialogue_record VALUES('old','team','w','pending','invalid-json',NULL)");
    await f.db.query("CREATE TRIGGER fail_recovery BEFORE UPDATE ON subagent_dialogue_record BEGIN SELECT RAISE(ABORT,'fixture boot storage failure'); END");
    const coordinator = newCoordinator(f.db);
    await expect(coordinator.onModuleInit()).rejects.toThrow('fixture boot storage failure');
    await f.db.query('DROP TRIGGER fail_recovery');
    await expect(newCoordinator(f.db).onModuleInit()).rejects.toThrow('fixture boot storage failure');
    const runId = randomUUID() as UUID;
    const added = coordinator.enqueueQuestion({ runId, subagentId: 'w', depth: 1, question: 'must not insert' });
    expect(await added.promise).toEqual({ status: 'error', error: 'SUBAGENT_DIALOGUE_PERSISTENCE_FAILED' });
    expect(await f.db.query('SELECT questionId,state,outcome FROM subagent_dialogue_record')).toEqual([{ questionId: 'old', state: 'pending', outcome: null }]);
  } finally {
    await f.db.destroy();
  }
});

const ownedCoordinators: SubagentDialogueCoordinator[] = [];
function newCoordinator(...args: ConstructorParameters<typeof SubagentDialogueCoordinator>) {
  const coordinator = new SubagentDialogueCoordinator(...args);
  ownedCoordinators.push(coordinator);
  return coordinator;
}
afterEach(async () => {
  await Promise.all(ownedCoordinators.splice(0).map((coordinator) => coordinator.onModuleDestroy()));
});

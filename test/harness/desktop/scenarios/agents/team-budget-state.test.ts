import { afterEach, expect, test } from 'bun:test';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { NormalizedTeamStore } from '@/server/lilka/messages/domain/services/normalized-team-store';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';

test('SC16 SC35 normalized legacy team migrates and concurrent worker updates survive restart', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, 'normalized-teams.sqlite'), entities: [] }).initialize();
  try {
    await db.query('CREATE TABLE acp_subagent_team_plan(leaderConversationId TEXT PRIMARY KEY,plan TEXT NOT NULL)');
    await db.query('INSERT INTO acp_subagent_team_plan VALUES (?,?)', [
      'team',
      JSON.stringify({
        version: 1,
        workers: [
          { state: 'pending', result: { text: 'a' } },
          { state: 'pending', result: { text: 'b' } },
        ],
      }),
    ]);
    const store = new NormalizedTeamStore<any>(db);
    expect((await store.load('team'))!.workers.length).toBe(2);
    const writes: any[] = [];
    const query = db.query.bind(db);
    db.query = (async (...args: any[]) => {
      if (args[0].startsWith('UPDATE acp_subagent_team_worker')) writes.push(args[1]);
      return query(...(args as Parameters<typeof query>));
    }) as typeof db.query;
    await Promise.all([
      store.updateWorker('team', 0, (w) => {
        w.state = 'completed';
        w.result = { text: 'new-a' };
      }),
      store.updateWorker('team', 1, (w) => {
        w.state = 'completed';
      }),
    ]);
    const restored = await new NormalizedTeamStore<any>(db).load('team');
    expect(restored.workers.map((w: any) => w.state)).toEqual(['completed', 'completed']);
    expect(restored.workers[0].result.text).toBe('new-a');
    expect(writes.length).toBe(2);
    expect(writes[0][0]).not.toContain('"b"');
    const saved = JSON.parse((await db.query('SELECT plan FROM acp_subagent_team_plan'))[0].plan);
    expect(saved.storageVersion).toBe(2);
    expect(saved.workers).toBeUndefined();
    await db.query('DELETE FROM acp_subagent_team_worker WHERE leaderConversationId=? AND workerIndex=?', ['team', 1]);
    await expect(store.load('team')).rejects.toThrow('ACP_TEAM_WORKER_STATE_CORRUPT');
  } finally {
    await db.destroy();
  }
});
test('SC17 SC22 aggregate dialogue rejects oversized questions/answers and cancelled questions never return', async () => {
  const coordinator = newCoordinator();
  coordinator.dialogueLimits.bytes = 12;
  coordinator.dialogueLimits.questions = 2;
  const run = 'r' as any;
  const first = coordinator.enqueueQuestion({ runId: run, subagentId: 'child', depth: 1, question: 'Q?', context: 'ctx' });
  coordinator.submitAnswer(first.questionId, 'A!');
  expect(await first.promise).toEqual({ status: 'answered', answer: 'A!' });
  expect(coordinator.dialogueUsage(run).bytes).toBe(7);
  const next = coordinator.enqueueQuestion({ runId: run, subagentId: 'child', depth: 1, question: 'next' });
  coordinator.submitAnswer(next.questionId, 'oversized');
  expect(await next.promise).toEqual({ status: 'error', error: 'SUBAGENT_DIALOGUE_BUDGET_EXCEEDED' });
  expect(() => coordinator.enqueueQuestion({ runId: run, subagentId: 'child', depth: 1, question: 'third' })).toThrow('SUBAGENT_DIALOGUE_BUDGET_EXCEEDED');
  coordinator.cancelAll(run);
  expect(coordinator.peekNext(run)).toBeNull();
  expect(coordinator.dialogueUsage(run).bytes).toBe(0);
  const abort = new AbortController();
  abort.abort();
  const cancelled = coordinator.enqueueQuestion({ runId: run, subagentId: 'child', depth: 1, question: 'x', abortSignal: abort.signal });
  expect(await cancelled.promise).toEqual({ status: 'cancelled', reason: 'aborted' });
  expect(coordinator.peekNext(run)).toBeNull();
});

test('SC21 durable dialogue preserves provenance and restart never requeues pending/cancelled questions', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, 'dialogue-durable.sqlite'), entities: [] }).initialize();
  try {
    const coordinator = newCoordinator(db);
    const run = 'durable-run' as any;
    const accepted = coordinator.enqueueQuestion({ runId: run, subagentId: 'worker1', depth: 1, question: 'necessary question', context: 'source:worker1' });
    expect(coordinator.peekNext(run)).toBeNull();
    await coordinator.flushDialogue(run);
    expect(coordinator.peekNext(run)?.questionId).toBe(accepted.questionId);
    coordinator.submitAnswer(accepted.questionId, 'necessary answer');
    expect(await accepted.promise).toEqual({ status: 'answered', answer: 'necessary answer' });
    const cancelled = coordinator.enqueueQuestion({ runId: run, subagentId: 'worker2', depth: 1, question: 'cancel me' });
    coordinator.cancelQuestion(cancelled.questionId);
    expect((await cancelled.promise).status).toBe('cancelled');
    coordinator.enqueueQuestion({ runId: run, subagentId: 'worker3', depth: 1, question: 'interrupted' });
    await coordinator.flushDialogue(run);
    const livePeer = newCoordinator(db);
    expect((await livePeer.readDurableDialogue(run))[2].outcome).toBeNull();
    await db.destroy();
    await db.initialize();
    const restart = newCoordinator(db);
    const records = await restart.readDurableDialogue(run);
    expect(records.length).toBe(3);
    expect(records[0].question.context).toBe('source:worker1');
    expect(records[0].outcome).toEqual({ status: 'answered', answer: 'necessary answer' });
    expect(records[1].outcome?.status).toBe('cancelled');
    expect(records[2].outcome).toEqual({ status: 'cancelled', reason: 'interrupted_restart' });
    expect(restart.peekNext(run)).toBeNull();
  } finally {
    await db.destroy();
  }
});

test('SC22 reconstructed dialogue bytes have an aggregate ceiling without implicit summarization', async () => {
  const coordinator = newCoordinator();
  coordinator.dialogueLimits.contextBytes = 13;
  const run = 'meter' as any;
  expect(await coordinator.consumeContext(run, ['needed answer', ''])).toBe(13);
  await expect(coordinator.consumeContext(run, ['x'])).rejects.toThrow('SUBAGENT_DIALOGUE_CONTEXT_BUDGET_EXCEEDED');
  coordinator.cancelAll(run);
  expect(await coordinator.consumeContext(run, ['fresh'])).toBe(5);
});

test('SC14 durable idle-parent wake starts only after the question is committed and visible', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, 'dialogue-idle.sqlite'), entities: [] }).initialize();
  try {
    const coordinator = newCoordinator(db);
    const parent = 'parent-idle' as any;
    let starts = 0;
    coordinator.setIdleParentStarter((id) => {
      starts++;
      expect(coordinator.peekNext(id)?.question).toBe('wake');
      coordinator.beginDrain(id);
      coordinator.submitAnswer(coordinator.peekNext(id)!.questionId, 'ready');
    });
    const question = coordinator.enqueueParentConversationQuestion({ parentConversationId: parent, subagentId: 'child', depth: 1, question: 'wake' });
    expect(starts).toBe(0);
    expect(await question.promise).toEqual({ status: 'answered', answer: 'ready' });
    expect(starts).toBe(1);
  } finally {
    await db.destroy();
  }
});

test('SC21 SC36 admission grants and suspended provider phases are durable and old epochs never resume', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const { AdmissionJournal } = await import('@/server/lilka/messages/domain/services/admission-journal');
  const { ExecutionAdmission } = await import('@/server/lilka/messages/domain/services/execution-admission');
  const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, 'admission-durable.sqlite'), entities: [] }).initialize();
  try {
    const journal = new AdmissionJournal(db, 'old-epoch');
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 2 });
    const lease = await admission.acquire({ team: 'team', provider: 'provider', journal });
    expect((await db.query('SELECT state FROM execution_admission_state'))[0].state).toBe('running');
    lease.release();
    await journal.flush();
    expect((await db.query('SELECT state FROM execution_admission_state'))[0].state).toBe('suspended');
    const restart = new AdmissionJournal(db, 'new-epoch');
    const next = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 2 });
    const active = await next.acquire({ team: 'new-team', provider: 'provider', journal: restart });
    const states = await db.query('SELECT epoch,state FROM execution_admission_state ORDER BY rowid');
    expect(states).toEqual([
      { epoch: 'old-epoch', state: 'interrupted' },
      { epoch: 'new-epoch', state: 'running' },
    ]);
    expect(next.snapshot().running).toBe(1);
    active.release();
    await restart.flush();
  } finally {
    await db.destroy();
  }
});

test('SC17 SC21 dialogue quantity and reconstructed bytes cannot reset across coordinator restart', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, 'dialogue-restart-budget.sqlite'), entities: [] }).initialize();
  try {
    const first = newCoordinator(db);
    first.dialogueLimits.questions = 1;
    first.dialogueLimits.contextBytes = 4;
    const run = 'same-run' as any;
    const question = first.enqueueQuestion({ runId: run, subagentId: 'worker', depth: 1, question: 'Q' });
    await first.flushDialogue(run);
    first.submitAnswer(question.questionId, 'A');
    await question.promise;
    await first.consumeContext(run, ['1234']);
    const restart = newCoordinator(db);
    restart.dialogueLimits.questions = 1;
    restart.dialogueLimits.contextBytes = 4;
    const exceeded = restart.enqueueQuestion({ runId: run, subagentId: 'worker', depth: 1, question: 'second' });
    expect(await exceeded.promise).toEqual({ status: 'error', error: 'SUBAGENT_DIALOGUE_BUDGET_EXCEEDED' });
    expect(restart.peekNext(run)).toBeNull();
    await expect(restart.consumeContext(run, ['x'])).rejects.toThrow('SUBAGENT_DIALOGUE_CONTEXT_BUDGET_EXCEEDED');
    expect((await restart.readDurableDialogue(run)).length).toBe(1);
  } finally {
    await db.destroy();
  }
});

test('SC36 admission reserves before slow journal I/O and exposes durable write failure', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const { AdmissionJournal } = await import('@/server/lilka/messages/domain/services/admission-journal');
  const { ExecutionAdmission } = await import('@/server/lilka/messages/domain/services/execution-admission');
  const { runSerializedTransaction } = await import('@/server/shared/helpers/sqlite-write-coordinator.helper');
  const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, 'admission-overload.sqlite'), entities: [] }).initialize();
  try {
    const journal = new AdmissionJournal(db);
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 2 });
    let unlock!: () => void;
    const blocked = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    const writer = runSerializedTransaction(db, async () => {
      await blocked;
    });
    const requests = Array.from({ length: 1000 }, () =>
      admission.acquire({ team: 't', provider: 'p', journal }).then(
        async (lease) => {
          await lease.release();
          return 'accepted';
        },
        (error) => error.message,
      ),
    );
    expect(admission.snapshot().pending).toBe(3);
    expect(journal.snapshot().pending).toBe(3);
    unlock();
    await writer;
    const outcomes = await Promise.all(requests);
    expect(outcomes.filter((value) => value === 'accepted').length).toBeLessThanOrEqual(3);
    expect(outcomes.filter((value) => value === 'ADMISSION_QUEUE_FULL').length).toBeGreaterThanOrEqual(997);
    expect(admission.snapshot().pending).toBe(0);
    await expect(admission.acquire({ team: 'x'.repeat(257), provider: 'p', journal })).rejects.toThrow('ADMISSION_SCOPE_INVALID');
    const lease = await admission.acquire({ team: 't', provider: 'p', journal });
    await db.query(
      "CREATE TRIGGER fail_admission_release BEFORE UPDATE ON execution_admission_state WHEN NEW.state='suspended' BEGIN SELECT RAISE(ABORT,'FIXTURE_ADMISSION_WRITE_FAILED'); END",
    );
    await expect(Promise.resolve(lease.release())).rejects.toThrow('FIXTURE_ADMISSION_WRITE_FAILED');
    expect(journal.snapshot().failed).toBe(true);
    await expect(admission.acquire({ team: 't', provider: 'p', journal })).rejects.toThrow('FIXTURE_ADMISSION_WRITE_FAILED');
    expect(admission.snapshot().pending).toBe(0);
  } finally {
    await db.destroy();
  }
});
test('SC35 normalized targeted update does not hydrate 1000 unrelated large worker payloads', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, 'team-targeted-1000.sqlite'), entities: [] }).initialize();
  try {
    await db.query('CREATE TABLE acp_subagent_team_plan(leaderConversationId TEXT PRIMARY KEY,plan TEXT NOT NULL)');
    await db.query('INSERT INTO acp_subagent_team_plan VALUES (?,?)', ['team', JSON.stringify({ version: 1, storageVersion: 2, workerCount: 1001 })]);
    const store = new NormalizedTeamStore<any>(db);
    await db.query(
      'CREATE TABLE acp_subagent_team_worker(leaderConversationId TEXT,workerIndex INTEGER,revision INTEGER NOT NULL DEFAULT 0,worker TEXT,PRIMARY KEY(leaderConversationId,workerIndex))',
    );
    await db.transaction(async (manager) => {
      for (let index = 0; index < 1001; index++)
        await manager.query('INSERT INTO acp_subagent_team_worker(leaderConversationId,workerIndex,worker) VALUES (?,?,?)', [
          'team',
          index,
          JSON.stringify({ state: 'pending', result: { text: index === 0 ? 'target' : 'X'.repeat(8192) } }),
        ]);
    });
    const queries: string[] = [];
    const query = db.query.bind(db);
    db.query = (async (...args: any[]) => {
      queries.push(args[0]);
      return query(...(args as Parameters<typeof query>));
    }) as typeof db.query;
    await store.updateWorker('team', 0, (worker) => {
      worker.state = 'completed';
    });
    expect(queries.filter((sql) => sql.startsWith('SELECT worker'))).toEqual([
      'SELECT worker,revision FROM acp_subagent_team_worker WHERE leaderConversationId=? AND workerIndex=?',
    ]);
    expect(queries.some((sql) => sql.includes('ORDER BY workerIndex'))).toBe(false);
    expect((await query('SELECT revision FROM acp_subagent_team_worker WHERE workerIndex=1000'))[0].revision).toBe(0);
  } finally {
    await db.destroy();
  }
});

test('SC21 admission metadata retention prunes only inactive bounded rows', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const { AdmissionJournal } = await import('@/server/lilka/messages/domain/services/admission-journal');
  const { ExecutionAdmission } = await import('@/server/lilka/messages/domain/services/execution-admission');
  const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, 'admission-retention.sqlite'), entities: [] }).initialize();
  try {
    const journal = new AdmissionJournal(db, 'epoch', { rows: 2, pending: 8, keyBytes: 256 });
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 2 });
    for (let index = 0; index < 5; index++) {
      const lease = await admission.acquire({ team: 't', provider: 'p', journal });
      await lease.release();
      expect((await db.query('SELECT COUNT(*) AS count FROM execution_admission_state'))[0].count).toBeLessThanOrEqual(2);
    }
    expect((await db.query('SELECT state FROM execution_admission_state')).every((row: any) => row.state === 'suspended')).toBe(true);
  } finally {
    await db.destroy();
  }
});

test('SC15 cancellation settles before blocked journal while ownership remains reserved', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const { AdmissionJournal } = await import('@/server/lilka/messages/domain/services/admission-journal');
  const { ExecutionAdmission } = await import('@/server/lilka/messages/domain/services/execution-admission');
  const { runSerializedTransaction } = await import('@/server/shared/helpers/sqlite-write-coordinator.helper');
  const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, 'admission-cancel-blocked.sqlite'), entities: [] }).initialize();
  try {
    let unlock!: () => void;
    const barrier = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    const writer = runSerializedTransaction(db, async () => {
      await barrier;
    });
    const journal = new AdmissionJournal(db);
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 1 });
    const abort = new AbortController();
    const waiting = admission.acquire({ team: 't', provider: 'p', journal, signal: abort.signal });
    abort.abort();
    await expect(waiting).rejects.toThrow('ADMISSION_CANCELLED');
    expect(admission.snapshot().pending).toBe(1);
    expect(admission.snapshot().running).toBe(0);
    unlock();
    await writer;
    await journal.flush();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await journal.flush();
    expect(admission.snapshot().pending).toBe(0);
    expect((await db.query('SELECT state FROM execution_admission_state'))[0].state).toBe('cancelled');
  } finally {
    await db.destroy();
  }
});
test('SC21 durable dialogue terminal identities cannot reopen and large failure reasons cannot bypass quota', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, 'dialogue-terminal-id.sqlite'), entities: [] }).initialize();
  try {
    const run = 'terminal' as any;
    const input = { runId: run, questionId: 'stable-question', subagentId: 'worker', depth: 1, question: 'Q' };
    const first = newCoordinator(db);
    const question = first.enqueueQuestionWithId(input);
    await first.flushDialogue(run);
    first.submitAnswer(question.questionId, 'A');
    await question.promise;
    const again = first.enqueueQuestionWithId(input);
    expect(await again.promise).toEqual({ status: 'error', error: 'SUBAGENT_DIALOGUE_ALREADY_SETTLED' });
    expect(first.peekNext(run)).toBeNull();
    const restarted = newCoordinator(db);
    const duplicate = restarted.enqueueQuestionWithId(input);
    expect(await duplicate.promise).toEqual({ status: 'error', error: 'SUBAGENT_DIALOGUE_ALREADY_SETTLED' });
    expect((await restarted.readDurableDialogue(run))[0].outcome).toEqual({ status: 'answered', answer: 'A' });
    const oversized = restarted.enqueueQuestion({ runId: run, subagentId: 'worker', depth: 1, question: 'why' });
    await restarted.flushDialogue(run);
    restarted.failQuestion(oversized.questionId, 'X'.repeat(2 * 1024 * 1024));
    expect(await oversized.promise).toEqual({ status: 'error', error: 'SUBAGENT_DIALOGUE_BUDGET_EXCEEDED' });
    const stored = await restarted.readDurableDialogue(run);
    expect(JSON.stringify(stored).length).toBeLessThan(4096);
  } finally {
    await db.destroy();
  }
});

test('SC21 cancellation remains durably recordable at the accepted dialogue byte ceiling', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, 'dialogue-cancel-ceiling.sqlite'), entities: [] }).initialize();
  try {
    const coordinator = newCoordinator(db);
    coordinator.dialogueLimits.bytes = 1024;
    const run = 'ceiling' as any;
    const question = coordinator.enqueueQuestion({ runId: run, subagentId: 'worker', depth: 1, question: 'q'.repeat(896) });
    await coordinator.flushDialogue(run);
    coordinator.cancelQuestion(question.questionId);
    expect(await question.promise).toEqual({ status: 'cancelled', reason: 'cancelled' });
    expect((await coordinator.readDurableDialogue(run))[0].outcome).toEqual({ status: 'cancelled', reason: 'cancelled' });
  } finally {
    await db.destroy();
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

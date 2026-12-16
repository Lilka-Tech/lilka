import { afterEach, describe, expect, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AdmissionJournal } from '@/server/lilka/messages/domain/services/admission-journal';
import { ConversationGenerationBootstrapService } from '@/server/lilka/messages/domain/services/conversation-generation-bootstrap.service';
import { ConversationOrphanPrefixRecoveryService } from '@/server/lilka/messages/domain/services/conversation-orphan-prefix-recovery.service';
import { ExecutionAdmission } from '@/server/lilka/messages/domain/services/execution-admission';
import { NormalizedTeamStore } from '@/server/lilka/messages/domain/services/normalized-team-store';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import { recoverOrphanSubagentReceipts } from '@/server/lilka/messages/domain/services/subagent-receipt-recovery';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { desktopStreamBudget, dialogueResourceSnapshot, streamResourceSnapshot } from '@/server/shared/helpers/http/stream-resource-budget';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';

const ownedCoordinators: SubagentDialogueCoordinator[] = [];
function newCoordinator(...args: ConstructorParameters<typeof SubagentDialogueCoordinator>) {
  const coordinator = new SubagentDialogueCoordinator(...args);
  ownedCoordinators.push(coordinator);
  return coordinator;
}
afterEach(async () => {
  await Promise.all(ownedCoordinators.splice(0).map((coordinator) => coordinator.onModuleDestroy()));
});

const runId = () => randomUUID() as UUID;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Orphan subagent receipt recovery across SQLite restart', () => {
  async function receiptFixture() {
    if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
    const db = await new DataSource({
      type: 'sqlite',
      database: join(process.env.LILKA_DATA_DIR, `receipt-recovery-${randomUUID()}.sqlite`),
      entities: [ExecutionTraceEntity, ExecutionModelCallEntity, ResponsePartBatchEntity, TraceEventEntity],
      synchronize: true,
    }).initialize();
    await db.query('CREATE TABLE project_entity(id TEXT PRIMARY KEY,ownerId TEXT)');
    await db.query('CREATE TABLE conversation_entity(id TEXT PRIMARY KEY,parentConversationId TEXT,projectId TEXT)');
    await db.query(
      'CREATE TABLE message_entity(id TEXT PRIMARY KEY,role TEXT,actorUserId TEXT,conversationId TEXT,generationRunId TEXT,providerMetadata TEXT,streamParts TEXT,content TEXT,lifecycleStatus TEXT,contextExclusionReason TEXT)',
    );
    const owner = randomUUID(),
      project = randomUUID(),
      parent = randomUUID(),
      leader = randomUUID(),
      worker = randomUUID();
    await db.query('INSERT INTO project_entity VALUES(?,?)', [project, owner]);
    for (const [id, p] of [
      [parent, null],
      [leader, parent],
      [worker, leader],
    ])
      await db.query('INSERT INTO conversation_entity VALUES(?,?,?)', [id, p, project]);
    const send = async (source: string, target: string, status = 'processing', currentRunId?: string) => {
      const user = randomUUID(),
        card = randomUUID(),
        receiptId = randomUUID();
      const provenance = {
        sourceConversationId: source,
        targetConversationId: target,
        sourceConversationTitle: 'parent',
        targetConversationTitle: 'child',
        message: 'task',
      };
      const receipt = {
        receiptId,
        messageId: user,
        sourceMessageId: card,
        generationRunId: currentRunId ?? receiptId,
        subagentId: target,
        conversationId: target,
        deliveryStatus: 'received',
        executionStatus: status,
        conversationMessage: provenance,
        text: status === 'completed' ? 'prior terminal' : '',
      };
      const parts = [
        { type: 'tool-call', toolName: 'message_subagent', toolCallId: `delivery:${receiptId}`, input: { subagentId: target, message: 'task' } },
        { type: 'tool-result', toolName: 'message_subagent', toolCallId: `delivery:${receiptId}`, output: { ...receipt, durableReceipt: true } },
      ];
      await db.query('INSERT INTO message_entity VALUES(?,?,?,?,?,?,?,?,?,?)', [
        user,
        'user',
        owner,
        target,
        receiptId,
        JSON.stringify({ conversationMessage: provenance, subagentDelivery: receipt }),
        null,
        JSON.stringify([{ type: 'text', text: 'task' }]),
        'completed',
        null,
      ]);
      await db.query('INSERT INTO message_entity VALUES(?,?,?,?,?,?,?,?,?,?)', [
        card,
        'assistant',
        owner,
        source,
        null,
        JSON.stringify({ subagentDeliveryReceipt: receipt }),
        JSON.stringify(parts),
        JSON.stringify(''),
        'completed',
        'subagent_delivery_receipt',
      ]);
      return { user, card, receipt };
    };
    return { db, owner, project, parent, leader, worker, send };
  }

  async function receipts(db: DataSource, id: string) {
    const [row] = await db.query('SELECT providerMetadata FROM message_entity WHERE id=?', [id]);
    return JSON.parse(row.providerMetadata);
  }

  test('actual SQLite boot repairs two inline levels atomically on both sides without new messages or generation rows', async () => {
    const f = await receiptFixture();
    try {
      const a = await f.send(f.parent, f.leader),
        b = await f.send(f.leader, f.worker);
      const before = await f.db.query('SELECT id,content,generationRunId,lifecycleStatus FROM message_entity ORDER BY id');
      await f.db.destroy();
      await f.db.initialize();
      expect(await recoverOrphanSubagentReceipts(f.db)).toEqual({ recovered: 2, skipped: 0 });
      for (const delivery of [a, b]) {
        const source = (await receipts(f.db, delivery.card)).subagentDeliveryReceipt,
          target = (await receipts(f.db, delivery.user)).subagentDelivery;
        expect(source).toEqual(target);
        expect(source).toEqual({ ...delivery.receipt, executionStatus: 'failed', error: 'runtime_restart' });
        const [row] = await f.db.query('SELECT streamParts FROM message_entity WHERE id=?', [delivery.card]);
        expect(JSON.parse(row.streamParts)[1].output).toEqual({ ...source, durableReceipt: true });
      }
      expect(await f.db.query('SELECT id,content,generationRunId,lifecycleStatus FROM message_entity ORDER BY id')).toEqual(before);
      expect(await recoverOrphanSubagentReceipts(f.db)).toEqual({ recovered: 2, skipped: 0 });
      await f.db.destroy();
      await f.db.initialize();
      expect(await recoverOrphanSubagentReceipts(f.db)).toEqual({ recovered: 0, skipped: 0 });
    } finally {
      await f.db.destroy();
    }
  });

  test('preserves terminal copies and authoritative retry-attempt assistant without conflating receipt ID and current generation', async () => {
    const f = await receiptFixture();
    try {
      const terminal = await f.send(f.parent, f.leader, 'completed');
      const previous = await f.db.query('SELECT * FROM message_entity WHERE id IN (?,?) ORDER BY id', [terminal.user, terminal.card]);
      const attempt = randomUUID(),
        retry = await f.send(f.leader, f.worker, 'processing', attempt);
      await f.db.query('INSERT INTO message_entity VALUES(?,?,?,?,?,?,?,?,?,?)', [
        randomUUID(),
        'assistant',
        f.owner,
        f.worker,
        attempt,
        null,
        '[]',
        JSON.stringify([{ type: 'text', text: 'authoritative final' }]),
        'completed',
        null,
      ]);
      expect(await recoverOrphanSubagentReceipts(f.db)).toEqual({ recovered: 1, skipped: 0 });
      const repaired = (await receipts(f.db, retry.user)).subagentDelivery;
      expect(repaired.generationRunId).toBe(attempt);
      expect(repaired.receiptId).toBe(retry.receipt.receiptId);
      expect(repaired.executionStatus).toBe('completed');
      expect(repaired.text).toBe('authoritative final');
      expect(await f.db.query('SELECT * FROM message_entity WHERE id IN (?,?) ORDER BY id', [terminal.user, terminal.card])).toEqual(previous);
    } finally {
      await f.db.destroy();
    }
  });

  test('cross-owner/mismatched source pairs remain untouched and explicitly counted skipped', async () => {
    const f = await receiptFixture();
    try {
      const forged = await f.send(f.parent, f.leader);
      await f.db.query('UPDATE message_entity SET actorUserId=? WHERE id=?', [randomUUID(), forged.card]);
      const malformed = await f.send(f.leader, f.worker);
      await f.db.query('UPDATE message_entity SET streamParts=? WHERE id=?', ['not-json', malformed.card]);
      const scalar = await f.send(f.leader, f.worker);
      await f.db.query("UPDATE message_entity SET streamParts=json_set(streamParts,'$[1].output',?) WHERE id=?", ['not-json', scalar.card]);
      const before = await f.db.query('SELECT * FROM message_entity ORDER BY id');
      expect(await recoverOrphanSubagentReceipts(f.db)).toEqual({ recovered: 0, skipped: 3 });
      expect(await f.db.query('SELECT * FROM message_entity ORDER BY id')).toEqual(before);
    } finally {
      await f.db.destroy();
    }
  });

  test('second-copy failure rolls back source metadata and tool output; reopened connection can retry explicitly', async () => {
    const f = await receiptFixture();
    try {
      const delivery = await f.send(f.parent, f.leader),
        before = await f.db.query('SELECT * FROM message_entity ORDER BY id');
      await f.db.query(
        `CREATE TRIGGER fail_second_copy BEFORE UPDATE ON message_entity WHEN OLD.id='${delivery.user}' BEGIN SELECT RAISE(ABORT,'second copy failed'); END`,
      );
      await expect(recoverOrphanSubagentReceipts(f.db)).rejects.toThrow('second copy failed');
      expect(await f.db.query('SELECT * FROM message_entity ORDER BY id')).toEqual(before);
      await f.db.query('DROP TRIGGER fail_second_copy');
      await expect(recoverOrphanSubagentReceipts(f.db)).rejects.toThrow('second copy failed');
      await f.db.destroy();
      await f.db.initialize();
      expect(await recoverOrphanSubagentReceipts(f.db)).toEqual({ recovered: 1, skipped: 0 });
    } finally {
      await f.db.destroy();
    }
  });

  test('standalone orphan run commits confirmed journal prefix before receipt recovery derives terminal outcome', async () => {
    const f = await receiptFixture();
    try {
      const delivery = await f.send(f.parent, f.leader);
      await f.db.query(
        'CREATE TABLE conversation_generation_run_entity(id TEXT PRIMARY KEY,conversationId TEXT,status TEXT,error TEXT,errorCode TEXT,canResend INTEGER,startedAt TEXT,completedAt TEXT)',
      );
      for (const column of ['executionId', 'modelCallId', 'createdAt', 'failedAt', 'persistedAt', 'generationStartedAt'])
        await f.db.query(`ALTER TABLE message_entity ADD COLUMN ${column} TEXT`);
      await f.db.query("INSERT INTO conversation_generation_run_entity VALUES(?,?,'running',NULL,NULL,0,?,NULL)", [
        delivery.receipt.generationRunId,
        f.leader,
        new Date().toISOString(),
      ]);
      const trace = await f.db
        .getRepository(ExecutionTraceEntity)
        .save({ conversationId: f.leader, generationRunId: delivery.receipt.generationRunId, kind: 'conversation', projectId: f.project, status: 'running' });
      const call = await f.db
        .getRepository(ExecutionModelCallEntity)
        .save({ executionId: trace.id, idempotencyKey: 'held', status: 'streaming', preparedAt: new Date() });
      const body = JSON.stringify([{ partIndex: 0, type: 'text-delta', payload: { text: 'CONFIRMED_ONLY' } }]);
      const batch = await f.db.getRepository(ResponsePartBatchEntity).save({
        executionId: trace.id,
        modelCallId: call.id,
        partIndexStart: 0,
        partIndexEnd: 0,
        partCount: 1,
        body,
        byteLength: Buffer.byteLength(body),
        digest: createHash('sha256').update(body).digest('hex'),
        firstOccurredAt: new Date(),
        lastOccurredAt: new Date(),
      });
      expect(await recoverOrphanSubagentReceipts(f.db)).toEqual({ recovered: 1, skipped: 0 });
      const receipt = (await receipts(f.db, delivery.user)).subagentDelivery;
      expect(receipt.executionStatus).toBe('failed');
      expect(receipt.text).toBe('CONFIRMED_ONLY');
      expect((await f.db.query('SELECT status,errorCode FROM conversation_generation_run_entity'))[0]).toEqual({
        status: 'error',
        errorCode: 'runtime_restart',
      });
      const assistant = (
        await f.db.query("SELECT content,lifecycleStatus FROM message_entity WHERE conversationId=? AND generationRunId=? AND role='assistant'", [
          f.leader,
          delivery.receipt.generationRunId,
        ])
      )[0];
      expect(JSON.parse(assistant.content)).toBe('CONFIRMED_ONLY');
      expect(assistant.lifecycleStatus).toBe('failed');
      expect((await f.db.getRepository(ResponsePartBatchEntity).findOneByOrFail({ id: batch.id })).digest).toBe(batch.digest);
    } finally {
      await f.db.destroy();
    }
  });

  test('legacy schema defers only captured orphan IDs until actual generation bootstrap migration, preserving newly accepted receipts', async () => {
    const f = await receiptFixture();
    try {
      const old = await f.send(f.parent, f.leader);
      await f.db.query(
        'CREATE TABLE conversation_generation_run_entity(id TEXT PRIMARY KEY,conversationId TEXT,status TEXT,error TEXT,startedAt TEXT,completedAt TEXT)',
      );
      await f.db.query("INSERT INTO conversation_generation_run_entity VALUES(?,?,'running',NULL,?,NULL)", [
        old.receipt.generationRunId,
        f.leader,
        new Date().toISOString(),
      ]);
      const before = await f.db.query('SELECT * FROM message_entity ORDER BY id');
      expect(await recoverOrphanSubagentReceipts(f.db)).toEqual({ recovered: 0, skipped: 1 });
      expect(await f.db.query('SELECT * FROM message_entity ORDER BY id')).toEqual(before);
      const held = streamResourceSnapshot().replay.usedBytes;
      expect(held).toBe(1024 * 512);
      await f.db.destroy();
      await f.db.initialize();
      expect(await recoverOrphanSubagentReceipts(f.db)).toEqual({ recovered: 0, skipped: 1 });
      expect(streamResourceSnapshot().replay.usedBytes).toBe(held);
      const live = await f.send(f.leader, f.worker);
      await f.db.query('ALTER TABLE message_entity ADD COLUMN createdAt TEXT');
      await f.db.query('ALTER TABLE conversation_generation_run_entity ADD COLUMN errorCode TEXT');
      await f.db.query('ALTER TABLE conversation_generation_run_entity ADD COLUMN canResend INTEGER');
      const repo = {
        findByStatuses: async () => f.db.query("SELECT * FROM conversation_generation_run_entity WHERE status IN ('pending','running')"),
        update: async (id: string, change: Record<string, unknown>) => {
          await f.db.query(
            `UPDATE conversation_generation_run_entity SET ${Object.keys(change)
              .map((key) => `${key}=?`)
              .join(',')} WHERE id=?`,
            [...Object.values(change), id],
          );
        },
      };
      const logger = { info() {}, warn() {}, error() {} };
      const bootstrap = new ConversationGenerationBootstrapService(
        logger as ConstructorParameters<typeof ConversationGenerationBootstrapService>[0],
        repo as unknown as ConstructorParameters<typeof ConversationGenerationBootstrapService>[1],
        new ConversationOrphanPrefixRecoveryService(f.db),
      );
      await bootstrap.runPostListenBootstrap();
      expect(await recoverOrphanSubagentReceipts(f.db, () => false, true)).toEqual({ recovered: 1, skipped: 1 });
      expect((await receipts(f.db, old.user)).subagentDelivery.error).toBe('runtime_restart');
      expect((await receipts(f.db, old.card)).subagentDeliveryReceipt.executionStatus).toBe('failed');
      expect((await receipts(f.db, live.user)).subagentDelivery.executionStatus).toBe('processing');
      expect((await receipts(f.db, live.card)).subagentDeliveryReceipt.executionStatus).toBe('processing');
      expect((await f.db.query('SELECT COUNT(*) AS count FROM message_entity'))[0].count).toBe(4);
      expect(streamResourceSnapshot().replay.usedBytes).toBe(0);
    } finally {
      await f.db.destroy();
    }
  });
});

describe('Subagent dialogue boot recovery, normalized team store and global budgets', () => {
  const interrupted = { status: 'cancelled', reason: 'interrupted_restart' };

  async function dialogueBootFixture() {
    if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
    const filename = join(process.env.LILKA_DATA_DIR, `dialogue-boot-${randomUUID()}.sqlite`);
    const open = () => new DataSource({ type: 'sqlite', database: filename, entities: [] }).initialize();
    const db = await open();
    await db.query('CREATE TABLE subagent_dialogue_record(questionId TEXT PRIMARY KEY,runId TEXT,subagentId TEXT,state TEXT,payload TEXT,outcome TEXT)');
    return { db, open };
  }

  test('boot persists cancellation for arbitrary team IDs without hydrating payloads; terminals immutable and live peers do not sweep', async () => {
    const f = await dialogueBootFixture();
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
      const id = runId();
      const pending = coordinator.enqueueQuestion({ runId: id, subagentId: 'worker', depth: 1, question: 'live' });
      await coordinator.flushDialogue(id);
      const peer = newCoordinator(f.db);
      await peer.onModuleInit();
      expect((await peer.readDurableDialogue(id))[0].outcome).toBeNull();
      coordinator.cancelAll(id);
      expect((await pending.promise).status).toBe('cancelled');
    } finally {
      await f.db.destroy();
    }
  });

  test('actual same-DataSource reopen and fresh DataSource recover before a new durable question insertion', async () => {
    const f = await dialogueBootFixture();
    let db = f.db;
    try {
      for (const fresh of [false, true]) {
        const coordinator = newCoordinator(db);
        const id = runId();
        const old = coordinator.enqueueQuestion({ runId: id, subagentId: 'w', depth: 1, question: 'old' });
        await coordinator.flushDialogue(id);
        await db.destroy();
        db = fresh ? await f.open() : await db.initialize();
        const current = newCoordinator(db);
        const added = current.enqueueQuestion({ runId: id, subagentId: 'w2', depth: 1, question: 'new' });
        await current.flushDialogue(id);
        const rows = await current.readDurableDialogue(id);
        expect(rows.find((row) => row.question.questionId === old.questionId)?.outcome).toEqual(interrupted);
        expect(rows.find((row) => row.question.questionId === added.questionId)?.outcome).toBeNull();
        current.cancelAll(id);
        await added.promise;
      }
    } finally {
      await db.destroy();
    }
  });

  test('failed boot transaction is atomic and cached fail-closed for new question persistence', async () => {
    const f = await dialogueBootFixture();
    try {
      await f.db.query("INSERT INTO subagent_dialogue_record VALUES('old','team','w','pending','invalid-json',NULL)");
      await f.db.query("CREATE TRIGGER fail_recovery BEFORE UPDATE ON subagent_dialogue_record BEGIN SELECT RAISE(ABORT,'fixture boot storage failure'); END");
      const coordinator = newCoordinator(f.db);
      await expect(coordinator.onModuleInit()).rejects.toThrow('fixture boot storage failure');
      await f.db.query('DROP TRIGGER fail_recovery');
      await expect(newCoordinator(f.db).onModuleInit()).rejects.toThrow('fixture boot storage failure');
      const added = coordinator.enqueueQuestion({ runId: runId(), subagentId: 'w', depth: 1, question: 'must not insert' });
      expect(await added.promise).toEqual({ status: 'error', error: 'SUBAGENT_DIALOGUE_PERSISTENCE_FAILED' });
      expect(await f.db.query('SELECT questionId,state,outcome FROM subagent_dialogue_record')).toEqual([
        { questionId: 'old', state: 'pending', outcome: null },
      ]);
    } finally {
      await f.db.destroy();
    }
  });

  test('normalized legacy team migrates and concurrent targeted updates avoid hydrating 1000 unrelated workers', async () => {
    if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
    const db = await new DataSource({
      type: 'sqlite',
      database: join(process.env.LILKA_DATA_DIR, `normalized-teams-${randomUUID()}.sqlite`),
      entities: [],
    }).initialize();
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
      const saved = JSON.parse((await db.query('SELECT plan FROM acp_subagent_team_plan'))[0].plan);
      expect(saved.storageVersion).toBe(2);
      expect(saved.workers).toBeUndefined();
      await db.query('DELETE FROM acp_subagent_team_worker WHERE leaderConversationId=? AND workerIndex=?', ['team', 1]);
      await expect(store.load('team')).rejects.toThrow('ACP_TEAM_WORKER_STATE_CORRUPT');
    } finally {
      await db.destroy();
    }
  });

  test('admission reserves before slow journal I/O, exposes durable write failure and prunes bounded inactive rows', async () => {
    if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
    const db = await new DataSource({
      type: 'sqlite',
      database: join(process.env.LILKA_DATA_DIR, `admission-overload-${randomUUID()}.sqlite`),
      entities: [],
    }).initialize();
    try {
      const journal = new AdmissionJournal(db, 'epoch', { rows: 2, pending: 8, keyBytes: 256 });
      const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 2 });
      let unlock!: () => void;
      const blocked = new Promise<void>((resolve) => {
        unlock = resolve;
      });
      const writer = runSerializedTransaction(db, async () => {
        await blocked;
      });
      const requests = Array.from({ length: 100 }, () =>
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
      expect(outcomes.filter((value) => value === 'ADMISSION_QUEUE_FULL').length).toBeGreaterThanOrEqual(97);
      expect(admission.snapshot().pending).toBe(0);
      expect((await db.query('SELECT COUNT(*) AS count FROM execution_admission_state'))[0].count).toBeLessThanOrEqual(2);
      await expect(admission.acquire({ team: 'x'.repeat(257), provider: 'p', journal })).rejects.toThrow('ADMISSION_SCOPE_INVALID');
    } finally {
      await db.destroy();
    }
  });

  test('many suspended runs share dialogue stage and aggregate budget; cancel retains credits through blocked SQLite writer', async () => {
    if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
    const memCoordinator = newCoordinator();
    const scopes: UUID[] = [];
    const baseline = desktopStreamBudget.snapshot().usedBytes;
    let rejected = false;
    for (let index = 0; index < 32; index++) {
      const id = runId();
      scopes.push(id);
      try {
        memCoordinator.enqueueQuestion({ runId: id, subagentId: 'worker', depth: 1, question: 'x'.repeat(512 * 1024) });
      } catch {
        rejected = true;
        break;
      }
    }
    expect(rejected).toBe(true);
    expect(dialogueResourceSnapshot().usedBytes).toBeLessThanOrEqual(8 * 1024 * 1024);
    for (const id of scopes) memCoordinator.cancelAll(id);
    expect(dialogueResourceSnapshot().usedBytes).toBe(0);
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);

    const db = await new DataSource({
      type: 'sqlite',
      database: join(process.env.LILKA_DATA_DIR, `dialogue-global-${randomUUID()}.sqlite`),
      entities: [],
    }).initialize();
    const coordinator = newCoordinator(db);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      await coordinator.onModuleInit();
      let entered!: () => void;
      const ready = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const writer = runSerializedTransaction(db, async () => {
        entered();
        await gate;
      });
      await ready;
      const id = runId();
      const pending = coordinator.enqueueQuestion({ runId: id, subagentId: 'w', depth: 1, question: 'HELD' });
      await tick();
      coordinator.cancelAll(id);
      const held = dialogueResourceSnapshot().usedBytes;
      expect(held).toBeGreaterThan(0);
      await tick();
      expect(dialogueResourceSnapshot().usedBytes).toBe(held);
      release();
      await writer;
      expect((await pending.promise).status).toBe('cancelled');
      await coordinator.flushDialogue(id);
      await tick();
      expect(dialogueResourceSnapshot().usedBytes).toBe(0);
      expect(await db.query('SELECT state FROM subagent_dialogue_record')).toEqual([{ state: 'cancelled' }]);
    } finally {
      release();
      await coordinator.onModuleDestroy();
      await db.destroy();
    }
  });

  test('raw over-limit per-run dialogue history is rejected using SQL metadata before any history body read', async () => {
    if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
    const db = await new DataSource({
      type: 'sqlite',
      database: join(process.env.LILKA_DATA_DIR, `dialogue-raw-${randomUUID()}.sqlite`),
      entities: [],
    }).initialize();
    const coordinator = newCoordinator(db);
    try {
      await coordinator.onModuleInit();
      for (const oversized of [false, true]) {
        const id = runId();
        for (let index = 0; index < (oversized ? 1 : 129); index++) {
          const questionId = randomUUID();
          const payload = JSON.stringify({ questionId, runId: id, subagentId: 'w', depth: 1, question: oversized ? 'x'.repeat(2 * 1024 * 1024) : 'q' });
          await db.query("INSERT INTO subagent_dialogue_record VALUES(?,?,?,'answered',?,?)", [
            questionId,
            id,
            'w',
            payload,
            JSON.stringify({ status: 'answered', answer: 'a' }),
          ]);
        }
        const queries: string[] = [];
        const original = db.logger.logQuery;
        db.logger.logQuery = (query) => {
          queries.push(query);
        };
        try {
          const added = coordinator.enqueueQuestion({ runId: id, subagentId: 'w2', depth: 1, question: 'new' });
          expect(await added.promise).toEqual({ status: 'error', error: 'SUBAGENT_DIALOGUE_BUDGET_EXCEEDED' });
          await expect(coordinator.readDurableDialogue(id)).rejects.toThrow('BUDGET_EXCEEDED');
          expect(queries.some((query) => /SELECT (questionId,)?payload,outcome FROM/.test(query))).toBe(false);
        } finally {
          db.logger.logQuery = original;
          coordinator.cancelAll(id);
          await tick();
        }
      }
      expect(dialogueResourceSnapshot().usedBytes).toBe(0);
    } finally {
      await coordinator.onModuleDestroy();
      await db.destroy();
    }
  });
});

import { createHash } from 'node:crypto';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { recoverOrphanSubagentReceipts } from '@/server/lilka/messages/domain/services/subagent-receipt-recovery';

async function fixture() {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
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
  const f = await fixture();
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
  const f = await fixture();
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
  const f = await fixture();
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
  const f = await fixture();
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
  const f = await fixture();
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
    expect((await f.db.query('SELECT status,errorCode FROM conversation_generation_run_entity'))[0]).toEqual({ status: 'error', errorCode: 'runtime_restart' });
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
  const f = await fixture();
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
    const { streamResourceSnapshot } = await import('@/server/lilka/messages/domain/services/stream-resource-budget');
    const held = streamResourceSnapshot().replay.usedBytes;
    expect(held).toBe(1024 * 512);
    await f.db.destroy();
    await f.db.initialize();
    expect(await recoverOrphanSubagentReceipts(f.db)).toEqual({ recovered: 0, skipped: 1 });
    expect(streamResourceSnapshot().replay.usedBytes).toBe(held);
    const live = await f.send(f.leader, f.worker);
    await f.db.query('ALTER TABLE message_entity ADD COLUMN createdAt TEXT');
    const { ConversationGenerationBootstrapService } = await import('@/server/lilka/messages/domain/services/conversation-generation-bootstrap.service');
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
      f.db,
      new (await import('@/server/lilka/messages/domain/services/conversation-orphan-prefix-recovery.service')).ConversationOrphanPrefixRecoveryService(f.db),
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

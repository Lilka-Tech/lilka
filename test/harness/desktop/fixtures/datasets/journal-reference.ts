import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DataSource, type EntityManager, type EntitySchema } from 'typeorm';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';

/** Journal-only seed can be reused with real owner/message ORM entities already
 * created by a consumer test. It never replaces those entities or their schema. */
export async function seedJournalReferencePayload(
  manager: EntityManager,
  input: {
    messageId: string;
    conversationId?: string;
    taskId?: string;
    stepId?: string;
    taskInputMessageId?: string;
    generationRunId?: string;
    projectId: string | null;
    principalId: string;
    executionId?: string;
    parts?: Array<Record<string, any>>;
    redactedParts?: Array<Record<string, any>>;
  },
) {
  const executionId = input.executionId ?? randomUUID(),
    callId = randomUUID();
  const parts =
    input.parts ??
    Array.from({ length: 32 }, (_, index) => ({ type: 'tool-result', toolCallId: `fixture-${index}`, output: `RESULT_${index}_` + 'π🙂漢字'.repeat(64) }));
  if (parts.length > 10000) throw Error('REFERENCE_FIXTURE_TOO_LARGE');
  if (input.redactedParts && input.redactedParts.length !== parts.length) throw Error('REFERENCE_FIXTURE_REDACTION_RANGE_MISMATCH');
  const now = '2026-10-21 00:00:00';
  await manager.query(
    `INSERT INTO execution_trace_entity(id,conversationId,taskId,taskStepId,generationRunId,projectId,principalId,kind,status,schemaVersion,lastEventSequence) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    [
      executionId,
      input.conversationId ?? null,
      input.taskId ?? null,
      input.stepId ?? null,
      input.generationRunId ?? null,
      input.projectId,
      input.principalId,
      input.taskId ? 'task' : 'conversation',
      'completed',
      2,
      0,
    ],
  );
  const key = input.taskId ? `task:${input.taskId}:step:${input.stepId}:message:${input.taskInputMessageId}:backend:1` : `fixture:${callId}`;
  await manager.query(
    'INSERT INTO execution_model_call_entity(id,executionId,idempotencyKey,stepId,phase,status,preparedAt,nextPartIndex) VALUES(?,?,?,?,?,?,?,?)',
    [callId, executionId, key, input.stepId ?? null, 'initial', 'completed', now, parts.length],
  );
  const batches: any[] = [];
  for (let offset = 0; offset < parts.length; ) {
    let count = Math.min(16, parts.length - offset),
      rows: any[] = [],
      canonicalBody = '',
      body = '';
    while (count > 0) {
      rows = parts.slice(offset, offset + count).map((part, index) => {
        const { type, ...payload } = part;
        return { partIndex: offset + index, type, payload, occurredAt: '2026-10-21T00:00:00.000Z' };
      });
      canonicalBody = JSON.stringify(rows);
      const redactedRows = input.redactedParts
        ? input.redactedParts.slice(offset, offset + count).map((part, index) => {
            const { type, ...payload } = part;
            return { partIndex: offset + index, type, payload, occurredAt: '2026-10-21T00:00:00.000Z' };
          })
        : rows;
      body = JSON.stringify(redactedRows);
      if (Buffer.byteLength(body) <= 65536 && Buffer.byteLength(canonicalBody) <= 65536) break;
      count--;
    }
    if (!count) throw Error('REFERENCE_FIXTURE_BATCH_TOO_LARGE');
    const sequence = batches.length + 1,
      eventId = randomUUID(),
      id = randomUUID(),
      digest = createHash('sha256').update(body).digest('hex');
    await manager.query('INSERT INTO trace_event_entity(id,traceId,sequence,type,modelCallId,occurredAt) VALUES(?,?,?,?,?,?)', [
      eventId,
      executionId,
      sequence,
      'response.part',
      callId,
      now,
    ]);
    const canonicalDigest = createHash('sha256').update(canonicalBody).digest('hex');
    await manager.query(
      'INSERT INTO response_part_batch_entity(id,executionId,modelCallId,messageId,eventId,partIndexStart,partIndexEnd,partCount,byteLength,digest,body,canonicalBody,canonicalDigest,canonicalByteLength,purged,firstOccurredAt,lastOccurredAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [
        id,
        executionId,
        callId,
        input.messageId,
        eventId,
        offset,
        offset + rows.length - 1,
        rows.length,
        Buffer.byteLength(body),
        digest,
        body,
        canonicalBody,
        canonicalDigest,
        Buffer.byteLength(canonicalBody),
        0,
        now,
        now,
      ],
    );
    batches.push({ id, eventId, sequence, digest, body, canonicalBody, canonicalDigest, partIndexStart: offset, partIndexEnd: offset + rows.length - 1 });
    offset += count;
  }
  await manager.query('UPDATE execution_trace_entity SET lastEventSequence=? WHERE id=?', [batches.length, executionId]);
  const source = {
    type: 'journal-transcript-reference',
    version: 1,
    executionId,
    throughSequence: batches.length,
    ownerKind: input.taskId ? 'task' : 'conversation',
    ...(input.taskId ? { taskInputMessageId: input.taskInputMessageId } : {}),
  };
  await manager.query('UPDATE message_entity SET streamParts=?,generationRunId=?,actorUserId=?,modelCallId=?,executionId=? WHERE id=?', [
    JSON.stringify([source]),
    input.generationRunId ?? null,
    input.principalId,
    callId,
    executionId,
    input.messageId,
  ]);
  return { ...input, executionId, callId, source, batches, parts };
}

/** Minimal real file-SQLite fixture for reader/consumer tests without personal DB. */
export async function createJournalReferenceFixture(
  options: {
    parts?: Array<Record<string, any>>;
    redactedParts?: Array<Record<string, any>>;
    task?: boolean;
    journalEntities?: boolean;
    messageSchema?: EntitySchema;
  } = {},
) {
  const root = await mkdtemp(path.join(tmpdir(), 'lilka-reference-'));
  const entities = [
    ...(options.journalEntities ? [ExecutionTraceEntity, ExecutionModelCallEntity, TraceEventEntity, ResponsePartBatchEntity] : []),
    ...(options.messageSchema ? [options.messageSchema] : []),
  ];
  const db = await new DataSource({ type: 'sqlite', database: path.join(root, 'fixture.sqlite'), entities, synchronize: entities.length > 0 }).initialize();
  try {
    for (const statement of [
      'CREATE TABLE conversation_entity(id TEXT PRIMARY KEY,projectId TEXT)',
      'CREATE TABLE task_entity(id TEXT PRIMARY KEY,projectId TEXT)',
      'CREATE TABLE message_entity(id TEXT PRIMARY KEY,conversationId TEXT,taskId TEXT,stepId TEXT,actorUserId TEXT,generationRunId TEXT,modelCallId TEXT,executionId TEXT,streamParts TEXT,role TEXT,content TEXT,lifecycleStatus TEXT,createdAt TEXT,failedAt TEXT,persistedAt TEXT,generationStartedAt TEXT,providerMetadata TEXT)',
      'CREATE TABLE execution_trace_entity(id TEXT PRIMARY KEY,conversationId TEXT,taskId TEXT,taskStepId TEXT,generationRunId TEXT,projectId TEXT,principalId TEXT,kind TEXT,status TEXT,schemaVersion INTEGER,lastEventSequence INTEGER)',
      'CREATE TABLE execution_model_call_entity(id TEXT PRIMARY KEY,executionId TEXT,idempotencyKey TEXT,stepId TEXT,phase TEXT,status TEXT,preparedAt TEXT,nextPartIndex INTEGER)',
      'CREATE TABLE trace_event_entity(id TEXT PRIMARY KEY,traceId TEXT,sequence INTEGER,type TEXT,modelCallId TEXT,occurredAt TEXT)',
      'CREATE TABLE response_part_batch_entity(id TEXT PRIMARY KEY,executionId TEXT,modelCallId TEXT,messageId TEXT,eventId TEXT,partIndexStart INTEGER,partIndexEnd INTEGER,partCount INTEGER,byteLength INTEGER,digest TEXT,body TEXT,canonicalBody TEXT,canonicalDigest TEXT,canonicalByteLength INTEGER,purged INTEGER,firstOccurredAt TEXT,lastOccurredAt TEXT)',
    ])
      await db.query(statement.replace('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS '));
    const conversationId = randomUUID(),
      taskId = options.task ? randomUUID() : undefined,
      stepId = options.task ? randomUUID() : undefined,
      taskInputMessageId = options.task ? randomUUID() : undefined;
    await db.query('CREATE INDEX IF NOT EXISTS IDX_response_part_batch_eventId ON response_part_batch_entity(eventId)');
    const projectId = randomUUID(),
      principalId = randomUUID(),
      messageId = randomUUID(),
      generationRunId = options.task ? undefined : randomUUID();
    await db.query('INSERT INTO conversation_entity VALUES(?,?)', [conversationId, projectId]);
    if (taskId) {
      await db.query('INSERT INTO task_entity VALUES(?,?)', [taskId, projectId]);
      await db.query("INSERT INTO message_entity(id,taskId,stepId,role,content,lifecycleStatus) VALUES(?,?,?,'user',?,'completed')", [
        taskInputMessageId,
        taskId,
        stepId,
        JSON.stringify([{ type: 'text', text: 'TASK_INPUT' }]),
      ]);
    }
    await db.query("INSERT INTO message_entity(id,conversationId,taskId,stepId,role,content,lifecycleStatus) VALUES(?,?,?,?,'assistant',?,'completed')", [
      messageId,
      taskId ? null : conversationId,
      taskId ?? null,
      stepId ?? null,
      JSON.stringify('NARRATIVE'),
    ]);
    const seeded = await seedJournalReferencePayload(db.manager, {
      messageId,
      conversationId: taskId ? undefined : conversationId,
      taskId,
      stepId,
      taskInputMessageId,
      generationRunId,
      projectId,
      principalId,
      parts: options.parts,
      redactedParts: options.redactedParts,
    });
    return {
      root,
      db,
      ...seeded,
      close: async () => {
        await db.destroy();
        await rm(root, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await db.destroy();
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}

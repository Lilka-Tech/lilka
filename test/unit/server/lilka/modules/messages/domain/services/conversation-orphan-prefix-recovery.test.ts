import { describe, expect, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { JournalPartBuffer } from '@/server/lilka/execution-traces/application/services/journal-part-buffer';
import { ExecutionModelCallEntity } from '@/server/lilka/execution-traces/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/execution-traces/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/execution-traces/domain/services/trace-redaction.service';
import { ConversationGenerationBootstrapService } from '@/server/lilka/messages/domain/services/conversation-generation-bootstrap.service';
import { ConversationGenerationSubscribeGuardService } from '@/server/lilka/messages/domain/services/conversation-generation-subscribe-guard.service';
import { ConversationOrphanPrefixRecoveryService } from '@/server/lilka/messages/domain/services/conversation-orphan-prefix-recovery.service';
import { streamResourceSnapshot } from '@/server/lilka/messages/domain/services/stream-resource-budget';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const entities = [ExecutionTraceEntity, ExecutionModelCallEntity, ResponsePartBatchEntity, TraceEventEntity];
async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'lilka-orphan-prefix-'));
  const database = path.join(directory, 'journal.sqlite');
  let db = await new DataSource({
    type: 'sqlite',
    database,
    entities,
    synchronize: true,
  }).initialize();
  await db.query(
    'CREATE TABLE conversation_generation_run_entity(id TEXT PRIMARY KEY,conversationId TEXT,status TEXT,error TEXT,errorCode TEXT,canResend INTEGER,startedAt TEXT,completedAt TEXT)',
  );
  await db.query(
    'CREATE TABLE message_entity(id TEXT PRIMARY KEY,role TEXT,content TEXT,streamParts TEXT,conversationId TEXT,generationRunId TEXT,executionId TEXT,modelCallId TEXT,lifecycleStatus TEXT,createdAt TEXT,failedAt TEXT,persistedAt TEXT,generationStartedAt TEXT,actorUserId TEXT)',
  );
  const runId = randomUUID(),
    conversationId = randomUUID();
  await db.query("INSERT INTO conversation_generation_run_entity(id,conversationId,status,startedAt)VALUES(?,?,'running',?)", [
    runId,
    conversationId,
    new Date().toISOString(),
  ]);
  const trace = await db.getRepository(ExecutionTraceEntity).save({
    conversationId,
    generationRunId: runId,
    kind: 'conversation',
    projectId: randomUUID(),
    status: 'running',
  });
  const call = await db.getRepository(ExecutionModelCallEntity).save({
    executionId: trace.id,
    idempotencyKey: 'held-model',
    preparedAt: new Date(),
    status: 'streaming',
  });
  let index = 0;
  const append = async (text: string) => {
    const part = {
      partId: `${call.id}:${index}`,
      partIndex: index,
      type: 'text-delta',
      payload: {
        type: 'text-delta',
        text,
        journalSource: {
          streamKey: call.id,
          sourceStart: index,
          sourceEnd: index + 1,
          textStart: index,
          textEnd: index + text.length,
        },
      },
      occurredAt: new Date().toISOString(),
    };
    const body = JSON.stringify([part]);
    const batch = await db.getRepository(ResponsePartBatchEntity).save({
      executionId: trace.id,
      modelCallId: call.id,
      partIndexStart: index,
      partIndexEnd: index,
      partCount: 1,
      digest: createHash('sha256').update(body).digest('hex'),
      body,
      byteLength: Buffer.byteLength(body),
      firstOccurredAt: new Date(),
      lastOccurredAt: new Date(),
    });
    index++;
    return batch;
  };
  return {
    directory,
    database,
    runId,
    conversationId,
    trace,
    call,
    append,
    get db() {
      return db;
    },
    restart: async () => {
      await db.destroy();
      db = await new DataSource({
        type: 'sqlite',
        database,
        entities,
      }).initialize();
    },
    cleanup: async () => {
      if (db.isInitialized) await db.destroy();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

describe('A03/U08 durable orphan conversation prefix', () => {
  test('file restart while held restores only committed prefix once, with stable identity across repeated/concurrent recovery and no provider API', async () => {
    const f = await fixture();
    try {
      const batch = await f.append('CONFIRMED_PREFIX');
      expect(await f.db.query('SELECT id FROM message_entity')).toEqual([]);
      await f.restart();
      const first = new ConversationOrphanPrefixRecoveryService(f.db);
      const second = new ConversationOrphanPrefixRecoveryService(f.db);
      const [a, b] = await Promise.all([first.recover(f.runId), second.recover(f.runId)]);
      expect(a.messageId).toBeTruthy();
      expect(a).toEqual(b);
      const [message] = await f.db.query('SELECT * FROM message_entity');
      expect(JSON.parse(message.content)).toBe('CONFIRMED_PREFIX');
      expect(message.lifecycleStatus).toBe('failed');
      expect(message.generationRunId).toBe(f.runId);
      expect(JSON.parse(message.streamParts)[0].journalSource.sourceStart).toBe(0);
      expect((await f.db.getRepository(ResponsePartBatchEntity).findOneByOrFail({ id: batch.id })).messageId).toBe(a.messageId);
      const [run] = await f.db.query('SELECT * FROM conversation_generation_run_entity');
      expect(run).toMatchObject({
        status: 'error',
        errorCode: 'runtime_restart',
        canResend: 1,
      });
      expect((await f.db.getRepository(ExecutionModelCallEntity).findOneByOrFail({ id: f.call.id })).status).toBe('abandoned');
      expect((await f.db.getRepository(ExecutionTraceEntity).findOneByOrFail({ id: f.trace.id })).status).toBe('failed');
      await f.restart();
      expect(await new ConversationOrphanPrefixRecoveryService(f.db).recover(f.runId)).toEqual(a);
      expect((await f.db.query('SELECT id FROM message_entity')).length).toBe(1);
    } finally {
      await f.cleanup();
    }
  });
  test('paged committed batches preserve text ordering and journal identity without duplication', async () => {
    const f = await fixture();
    try {
      for (let i = 0; i < 19; i++) await f.append(String(i) + ':');
      await f.restart();
      await new ConversationOrphanPrefixRecoveryService(f.db).recover(f.runId);
      const [message] = await f.db.query('SELECT * FROM message_entity');
      expect(JSON.parse(message.content)).toBe(Array.from({ length: 19 }, (_, i) => String(i) + ':').join(''));
      expect(JSON.parse(message.streamParts)[0].journalSource.sourceEnd).toBe(19);
      expect((await f.db.query('SELECT id FROM response_part_batch_entity')).length).toBe(19);
    } finally {
      await f.cleanup();
    }
  });
  test('canonical assistant already persisted before runtime death is preserved', async () => {
    const f = await fixture();
    try {
      await f.append('prefix');
      const existing = randomUUID();
      await f.db.query(
        "INSERT INTO message_entity(id,role,content,conversationId,generationRunId,lifecycleStatus,createdAt)VALUES(?,'assistant',?,?,?,'completed',?)",
        [existing, JSON.stringify('full final'), f.conversationId, f.runId, new Date().toISOString()],
      );
      await f.restart();
      expect((await new ConversationOrphanPrefixRecoveryService(f.db).recover(f.runId)).messageId).toBe(existing);
      const rows = await f.db.query('SELECT * FROM message_entity');
      expect(rows.length).toBe(1);
      expect(rows[0].lifecycleStatus).toBe('completed');
      expect(JSON.parse(rows[0].content)).toBe('full final');
    } finally {
      await f.cleanup();
    }
  });
  for (const failure of ['purged', 'digest', 'oversize', 'gap', 'storage'])
    test(`recovery ${failure} failure leaves no fabricated message or terminal claim and permits explicit retry`, async () => {
      const f = await fixture();
      try {
        const batch = await f.append('only confirmed');
        if (failure === 'purged') await f.db.query('UPDATE response_part_batch_entity SET purged=1');
        if (failure === 'digest') await f.db.query("UPDATE response_part_batch_entity SET digest='bad'");
        if (failure === 'oversize') await f.db.query('UPDATE response_part_batch_entity SET byteLength=999999');
        if (failure === 'gap') await f.db.query('UPDATE response_part_batch_entity SET partIndexStart=5');
        if (failure === 'storage')
          await f.db.query("CREATE TRIGGER fail_prefix BEFORE INSERT ON message_entity BEGIN SELECT RAISE(ABORT,'fixture storage failure');END");
        await f.restart();
        await expect(new ConversationOrphanPrefixRecoveryService(f.db).recover(f.runId)).rejects.toThrow();
        expect(await f.db.query('SELECT id FROM message_entity')).toEqual([]);
        expect((await f.db.query('SELECT status FROM conversation_generation_run_entity'))[0].status).toBe('running');
        expect((await f.db.getRepository(ExecutionTraceEntity).findOneByOrFail({ id: f.trace.id })).status).toBe('running');
        if (failure === 'storage') await f.db.query('DROP TRIGGER fail_prefix');
        else
          await f.db.getRepository(ResponsePartBatchEntity).update(batch.id, {
            purged: false,
            digest: batch.digest,
            byteLength: batch.byteLength,
            partIndexStart: 0,
          });
        expect((await new ConversationOrphanPrefixRecoveryService(f.db).recover(f.runId)).messageId).toBeTruthy();
        expect((await f.db.query('SELECT id FROM message_entity')).length).toBe(1);
      } finally {
        await f.cleanup();
      }
    });
  test('bootstrap and persisted-error subscription repair use the same idempotent recovery', async () => {
    const f = await fixture();
    try {
      await f.append('restart prefix');
      await f.restart();
      const recovery = new ConversationOrphanPrefixRecoveryService(f.db);
      const repo = {
        findByStatuses: async () => f.db.query("SELECT * FROM conversation_generation_run_entity WHERE status='running'"),
        findById: async (id: string) => (await f.db.query('SELECT * FROM conversation_generation_run_entity WHERE id=?', [id]))[0],
        update: async () => {},
      };
      const logger = createPinoLoggerMock() as any;
      await new ConversationGenerationBootstrapService(logger, repo as any, undefined, recovery).runPostListenBootstrap();
      const replay = await new ConversationGenerationSubscribeGuardService(logger, repo as any, { getLiveRun: () => null } as any, recovery).prepare(
        f.runId as any,
      );
      expect(replay.continueLive).toBe(false);
      expect(replay.replay[0].type).toBe('generation-interrupted');
      expect((await f.db.query('SELECT id FROM message_entity')).length).toBe(1);
    } finally {
      await f.cleanup();
    }
  });
  test('recovery releases shared retention reservations after success and failure', async () => {
    expect(streamResourceSnapshot().aggregate.usedBytes).toBe(0);
  });
});

test('two independent SQLite connections race recovery without duplicating the canonical prefix', async () => {
  const f = await fixture();
  let other: DataSource | undefined;
  try {
    await f.append('only once');
    await f.restart();
    other = await new DataSource({
      type: 'sqlite',
      database: f.database,
      entities,
    }).initialize();
    const a = new ConversationOrphanPrefixRecoveryService(f.db),
      b = new ConversationOrphanPrefixRecoveryService(other);
    const recovered = await Promise.all([a.recover(f.runId), b.recover(f.runId)]);
    expect(recovered[0]).toEqual(recovered[1]);
    expect((await f.db.query('SELECT id FROM message_entity')).length).toBe(1);
  } finally {
    await other?.destroy();
    await f.cleanup();
  }
});

test('fallback calls retain separate journal stream identities while materializing ordered text', async () => {
  const f = await fixture();
  try {
    await f.append('A');
    const second = await f.db.getRepository(ExecutionModelCallEntity).save({
      executionId: f.trace.id,
      idempotencyKey: 'fallback',
      preparedAt: new Date(),
      status: 'streaming',
    });
    const payload = {
      type: 'text-delta',
      text: 'B',
      journalSource: {
        streamKey: second.id,
        sourceStart: 0,
        sourceEnd: 1,
        textStart: 0,
        textEnd: 1,
      },
    };
    const body = JSON.stringify([
      {
        partId: second.id + ':0',
        partIndex: 0,
        type: 'text-delta',
        payload,
        occurredAt: new Date().toISOString(),
      },
    ]);
    await f.db.getRepository(ResponsePartBatchEntity).save({
      executionId: f.trace.id,
      modelCallId: second.id,
      partIndexStart: 0,
      partIndexEnd: 0,
      partCount: 1,
      digest: createHash('sha256').update(body).digest('hex'),
      body,
      byteLength: Buffer.byteLength(body),
      firstOccurredAt: new Date(),
      lastOccurredAt: new Date(),
    });
    await f.restart();
    await new ConversationOrphanPrefixRecoveryService(f.db).recover(f.runId);
    const [message] = await f.db.query('SELECT * FROM message_entity');
    expect(JSON.parse(message.content)).toBe('AB');
    expect(JSON.parse(message.streamParts).map((p: any) => p.journalSource.streamKey)).toEqual([f.call.id, second.id]);
  } finally {
    await f.cleanup();
  }
});

test('real journal buffer commits held prefix and discards uncommitted tail before connection restart', async () => {
  const f = await fixture();
  try {
    const absent = {
      findOne: async () => null,
      find: async () => [],
      findBy: async () => [],
      update: async () => undefined,
    };
    const redaction = new TraceRedactionService();
    const traces = new ExecutionTraceService(
      createPinoLoggerMock() as any,
      f.db.getRepository(ExecutionTraceEntity),
      f.db.getRepository(TraceEventEntity),
      absent as any,
      absent as any,
      absent as any,
      absent as any,
      redaction,
      undefined,
      f.db,
    );
    const journal = new ExecutionJournalService(
      f.db.getRepository(ExecutionModelCallEntity),
      f.db.getRepository(ResponsePartBatchEntity),
      traces,
      redaction,
      f.db,
    );
    const buffer = new JournalPartBuffer(journal, f.trace.id, f.call.id);
    await buffer.append({ type: 'text-delta', text: 'COMMITTED' });
    await buffer.flush();
    await buffer.append({
      type: 'text-delta',
      text: 'FORBIDDEN_UNCOMMITTED_TAIL',
    });
    buffer.cancel(new Error('fixture runtime loss'));
    await f.restart();
    await new ConversationOrphanPrefixRecoveryService(f.db).recover(f.runId);
    const [message] = await f.db.query('SELECT * FROM message_entity');
    expect(JSON.parse(message.content)).toBe('COMMITTED');
    expect(message.streamParts).not.toContain('FORBIDDEN');
    expect((await f.db.query('SELECT DISTINCT messageId FROM trace_event_entity WHERE modelCallId IS NOT NULL')).map((row: any) => row.messageId)).toEqual([
      message.id,
    ]);
  } finally {
    await f.cleanup();
  }
});

test('over-budget recovery fails explicitly, retains canonical journal and never retries a model', async () => {
  const f = await fixture();
  try {
    for (let i = 0; i < 140; i++) await f.append('x'.repeat(16384));
    await f.restart();
    await expect(new ConversationOrphanPrefixRecoveryService(f.db).recover(f.runId)).rejects.toThrow('Run transcript retention exceeds');
    expect((await f.db.query('SELECT count(*) AS count FROM response_part_batch_entity'))[0].count).toBe(140);
    expect(await f.db.query('SELECT id FROM message_entity')).toEqual([]);
    expect((await f.db.query('SELECT status FROM conversation_generation_run_entity'))[0].status).toBe('running');
    expect(streamResourceSnapshot().aggregate.usedBytes).toBe(0);
  } finally {
    await f.cleanup();
  }
});

for (const legacy of [false, true])
  test(`restart recovery preserves ${legacy ? 'legacy textDelta' : '129 legitimate calls'}`, async () => {
    const f = await fixture();
    try {
      const count = legacy ? 1 : 129;
      for (let index = 0; index < count; index++) {
        const call = await f.db.getRepository(ExecutionModelCallEntity).save({
          executionId: f.trace.id,
          idempotencyKey: `review-${index}`,
          preparedAt: new Date(),
          status: 'streaming',
        });
        const payload = legacy ? { textDelta: 'LEGACY_CONFIRMED' } : { text: `${index}:` };
        const body = JSON.stringify([{ partIndex: 0, type: 'text-delta', payload }]);
        await f.db.getRepository(ResponsePartBatchEntity).save({
          executionId: f.trace.id,
          modelCallId: call.id,
          partIndexStart: 0,
          partIndexEnd: 0,
          partCount: 1,
          digest: createHash('sha256').update(body).digest('hex'),
          body,
          byteLength: Buffer.byteLength(body),
          firstOccurredAt: new Date(),
          lastOccurredAt: new Date(),
        });
      }
      await f.restart();
      await new ConversationOrphanPrefixRecoveryService(f.db).recover(f.runId);
      const [message] = await f.db.query('SELECT content FROM message_entity');
      expect(JSON.parse(message.content)).toBe(legacy ? 'LEGACY_CONFIRMED' : Array.from({ length: count }, (_, index) => `${index}:`).join(''));
      expect(streamResourceSnapshot().aggregate.usedBytes).toBe(0);
    } finally {
      await f.cleanup();
    }
  });

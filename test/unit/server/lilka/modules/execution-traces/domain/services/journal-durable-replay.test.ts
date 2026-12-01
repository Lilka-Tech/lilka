import { describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { migrateExecutionReplayLookupSchema } from '@/server/lilka/bootstrap/initialize-lilka-data-source';
import { MessageStreamService } from '@/server/lilka/messages/domain/services/message-stream.service';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { JournalPartBuffer } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const entities = [ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity, ResponsePartBatchEntity];
const absent = { findOne: async () => null, find: async () => [], findBy: async () => [], update: async () => undefined };
function journalFor(db: DataSource) {
  const redaction = new TraceRedactionService();
  const traces = new ExecutionTraceService(
    createPinoLoggerMock() as any,
    db.getRepository(ExecutionTraceEntity),
    db.getRepository(TraceEventEntity),
    absent as any,
    absent as any,
    absent as any,
    absent as any,
    redaction,
    undefined,
    db,
  );
  return new ExecutionJournalService(db.getRepository(ExecutionModelCallEntity), db.getRepository(ResponsePartBatchEntity), traces, redaction, db);
}
async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'lilka-replay-SC21-'));
  const database = path.join(directory, 'journal.sqlite');
  const db = await new DataSource({ type: 'sqlite', database, entities, synchronize: true }).initialize();
  const taskId = randomUUID();
  const trace = await db.getRepository(ExecutionTraceEntity).save({ taskId, projectId: randomUUID(), kind: 'task', status: 'running', schemaVersion: 2 });
  const journal = journalFor(db);
  const call = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'fixture-turn' });
  return { directory, database, db, taskId, trace, journal, call };
}

describe('A03/A04 file SQLite durability', () => {
  test('SC20/SC21 stable within-batch cursor reconnects after actual connection restart; provisional A commitAB has source offsets', async () => {
    const f = await fixture();
    let restarted: DataSource | undefined;
    try {
      const buffer = new JournalPartBuffer(f.journal, f.trace.id, f.call.id);
      const provisional = await buffer.append({ type: 'reasoning-delta', text: 'A' });
      await buffer.append({ type: 'reasoning-delta', text: 'B' });
      await buffer.append({ type: 'tool-call', toolCallId: 'one', toolName: 'fixture', input: {} });
      await buffer.flush();
      const first = await f.journal.readTaskParts({ taskId: f.taskId });
      expect(first.events).toHaveLength(2);
      expect((provisional as any).journalSource).toMatchObject({ sourceStart: 0, sourceEnd: 1, textStart: 0, textEnd: 1 });
      expect(first.events[0].payload).toMatchObject({ text: 'AB', journalSource: { sourceStart: 0, sourceEnd: 2, textStart: 0, textEnd: 2 } });
      const seenEnd = (provisional as any).journalSource.textEnd;
      expect(String(first.events[0].payload.text).slice(seenEnd)).toBe('B');
      const cursor = first.events[0].cursor;
      await f.db.destroy();
      restarted = await new DataSource({ type: 'sqlite', database: f.database, entities }).initialize();
      const recovered = journalFor(restarted);
      const remaining = await recovered.readTaskParts({
        taskId: f.taskId,
        executionId: cursor.executionId,
        afterSequence: cursor.sequence,
        afterPartIndex: cursor.partIndex,
      });
      expect(remaining.events).toHaveLength(1);
      expect(remaining.events[0].payload.type).toBe('tool-call');
      expect(remaining.events[0].id).toBe(first.events[1].id);
      await recovered.closeModelCall(f.call.id, 'completed');
      await restarted.getRepository(ExecutionTraceEntity).update(f.trace.id, { status: 'completed' });
      const stream = new MessageStreamService(createPinoLoggerMock() as any, recovered);
      const replayed: any[] = [];
      for await (const event of stream.subscribeTask(f.taskId, undefined, {
        executionId: cursor.executionId,
        fromSequence: cursor.sequence,
        fromPartIndex: cursor.partIndex,
      }))
        replayed.push(event);
      expect(replayed.map((event) => event.type)).toEqual(['tool-call', 'stream-terminal']);
      expect(new Set(replayed.map((event) => event.id)).size).toBe(replayed.length);
    } finally {
      if (f.db.isInitialized) await f.db.destroy();
      if (restarted?.isInitialized) await restarted.destroy();
      await rm(f.directory, { recursive: true, force: true });
    }
  });

  test('SC18/SC21 durable pagination hands off to new commits without rerun, bounds each page and reports gaps', async () => {
    const f = await fixture();
    try {
      for (let index = 0; index < 12; index++)
        await f.journal.appendPartBatch({
          executionId: f.trace.id,
          modelCallId: f.call.id,
          parts: [{ partIndex: index, partId: `p${index}`, type: 'text-delta', occurredAt: new Date(), payload: { text: `${index}` } }],
        });
      const ids: string[] = [];
      let cursor = 0;
      let pages = 0;
      do {
        const page = await f.journal.readTaskParts({ taskId: f.taskId, executionId: f.trace.id, afterSequence: cursor, limit: 250 });
        if (!page.events.length) break;
        expect(page.events.length).toBeLessThanOrEqual(4);
        ids.push(...page.events.map((event) => event.id));
        cursor = page.watermark;
        pages++;
      } while (pages < 20);
      expect(ids).toHaveLength(12);
      expect(new Set(ids).size).toBe(12);
      expect(pages).toBe(3);
      await f.journal.appendPartBatch({
        executionId: f.trace.id,
        modelCallId: f.call.id,
        parts: [{ partIndex: 12, partId: 'live', type: 'text-delta', occurredAt: new Date(), payload: { text: 'live' } }],
      });
      const live = await f.journal.readTaskParts({ taskId: f.taskId, executionId: f.trace.id, afterSequence: cursor });
      expect(live.events.map((event) => event.id)).toEqual(['live']);
      expect((await f.journal.readTaskParts({ taskId: f.taskId, afterSequence: 999999 })).gap).toBe(true);
      await f.db.getRepository(ResponsePartBatchEntity).update({ modelCallId: f.call.id, partIndexStart: 0 }, { purged: true, body: null });
      expect((await f.journal.readTaskParts({ taskId: f.taskId })).gap).toBe(true);
    } finally {
      await f.db.destroy();
      await rm(f.directory, { recursive: true, force: true });
    }
  });

  test('SC35 legacy parts without IDs retain stable identity mid-batch and reject invalid epoch/part cursors', async () => {
    const f = await fixture();
    try {
      await f.journal.appendPartBatch({
        executionId: f.trace.id,
        modelCallId: f.call.id,
        parts: [0, 1].map((partIndex) => ({ partIndex, type: 'text-delta', occurredAt: new Date(), payload: { text: String(partIndex) } })),
      });
      const initial = await f.journal.readTaskParts({ taskId: f.taskId });
      const next = await f.journal.readTaskParts({
        taskId: f.taskId,
        executionId: f.trace.id,
        afterSequence: initial.events[0].sequence,
        afterPartIndex: initial.events[0].partIndex,
      });
      expect(next.events.map((event) => event.id)).toEqual([initial.events[1].id]);
      await expect(f.journal.readTaskParts({ taskId: f.taskId, executionId: randomUUID() })).rejects.toThrow('Invalid journal replay epoch');
      await expect(
        f.journal.readTaskParts({ taskId: f.taskId, executionId: f.trace.id, afterSequence: initial.events[0].sequence, afterPartIndex: 999 }),
      ).rejects.toThrow('Invalid journal replay part cursor');
    } finally {
      await f.db.destroy();
      await rm(f.directory, { recursive: true, force: true });
    }
  });

  test('SC20 source offsets reconcile the same provisional prefix across different durable batching', async () => {
    for (const split of [false, true]) {
      const f = await fixture();
      try {
        const buffer = new JournalPartBuffer(f.journal, f.trace.id, f.call.id);
        const prefix = await buffer.append({ type: 'reasoning-delta', text: 'A' });
        if (split) await buffer.flush();
        await buffer.append({ type: 'reasoning-delta', text: 'B' });
        await buffer.flush();
        const page = await f.journal.readTaskParts({ taskId: f.taskId });
        let end = (prefix as any).journalSource.textEnd;
        let text = 'A';
        for (const event of page.events) {
          const source = event.payload.journalSource as any;
          if (source.textEnd > end) {
            text += String(event.payload.text).slice(Math.max(0, end - source.textStart));
            end = source.textEnd;
          }
        }
        expect(text).toBe('AB');
        expect(end).toBe(2);
      } finally {
        await f.db.destroy();
        await rm(f.directory, { recursive: true, force: true });
      }
    }
  });

  test('existing SQLite replay index migration is additive, idempotent and used for event lookup', async () => {
    const f = await fixture();
    try {
      await f.db.query('DROP INDEX IF EXISTS IDX_response_part_batch_eventId');
      await migrateExecutionReplayLookupSchema(f.db);
      await migrateExecutionReplayLookupSchema(f.db);
      const indexes = await f.db.query('PRAGMA index_list(response_part_batch_entity)');
      expect(indexes.filter((row: any) => row.name === 'IDX_response_part_batch_eventId')).toHaveLength(1);
      const plan = await f.db.query('EXPLAIN QUERY PLAN SELECT id FROM response_part_batch_entity WHERE eventId=?', ['fixture']);
      expect(JSON.stringify(plan)).toContain('IDX_response_part_batch_eventId');
      expect(await f.journal.getModelCall(f.call.id)).toMatchObject({ id: f.call.id, nextPartIndex: 0 });
    } finally {
      await f.db.destroy();
      await rm(f.directory, { recursive: true, force: true });
    }
  });

  test('SC19 real SQLite disk-full rolls back the attempted batch and preserves only confirmed prefix', async () => {
    const f = await fixture();
    try {
      await f.journal.appendPartBatch({
        executionId: f.trace.id,
        modelCallId: f.call.id,
        parts: [{ partIndex: 0, type: 'text-delta', occurredAt: new Date(), payload: { text: 'confirmed' } }],
      });
      const [{ page_count: pages }] = await f.db.query('PRAGMA page_count');
      await f.db.query(`PRAGMA max_page_count=${pages}`);
      await expect(
        f.journal.appendPartBatch({
          executionId: f.trace.id,
          modelCallId: f.call.id,
          parts: [{ partIndex: 1, type: 'tool-result', occurredAt: new Date(), payload: { output: 'x'.repeat(50000) } }],
        }),
      ).rejects.toThrow();
      expect((await f.journal.getModelCall(f.call.id)).nextPartIndex).toBe(1);
      expect((await f.journal.readTaskParts({ taskId: f.taskId })).events.map((event) => event.payload.text)).toEqual(['confirmed']);
    } finally {
      await f.db.destroy();
      await rm(f.directory, { recursive: true, force: true });
    }
  });
});

import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import path from 'node:path';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { JournalPartBuffer } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { StreamResourceBudget } from '@/server/lilka/messages/domain/services/stream-resource-budget';
const absent = { findOne: async () => null, find: async () => [], findBy: async () => [], update: async () => undefined };
const logger = { info() {}, debug() {}, warn() {}, error() {} };
async function fixture() {
  if (!process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({
    type: 'sqlite',
    database: path.join(process.env.LILKA_DATA_DIR, `prefix-review-${randomUUID()}.sqlite`),
    entities: [ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity, ResponsePartBatchEntity],
    synchronize: true,
  }).initialize();
  const redaction = new TraceRedactionService();
  const traces = new ExecutionTraceService(
    logger as any,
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
  const journal = new ExecutionJournalService(db.getRepository(ExecutionModelCallEntity), db.getRepository(ResponsePartBatchEntity), traces, redaction, db);
  const trace = await db
    .getRepository(ExecutionTraceEntity)
    .save({ generationRunId: randomUUID(), conversationId: randomUUID(), projectId: randomUUID(), kind: 'conversation', status: 'running', schemaVersion: 2 });
  return { db, journal, trace };
}
test('committed loader reads every attempt once in commit order, excludes compaction/foreign execution, preserves batch identity and rejects corruption', async () => {
  const { db, journal, trace } = await fixture();
  try {
    const initial = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'first' }),
      retry = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'retry', phase: 'retry' }),
      compaction = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'compaction', phase: 'compaction' });
    const append = async (id: string, index: number, text: string) =>
      journal.appendPartBatch({
        executionId: trace.id,
        modelCallId: id,
        parts: [{ partId: `${id}:${index}`, partIndex: index, type: 'text-delta', occurredAt: new Date(), payload: { text } }],
      });
    await append(initial.id, 0, 'FIRST');
    await append(compaction.id, 0, 'PRIVATE_COMPACTION');
    await append(retry.id, 0, 'RETRY');
    await append(initial.id, 1, 'LATE_FIRST');
    const foreign = await db.getRepository(ExecutionTraceEntity).save({
      generationRunId: randomUUID(),
      conversationId: randomUUID(),
      projectId: randomUUID(),
      kind: 'conversation',
      status: 'running',
      schemaVersion: 2,
    });
    const other = await journal.startModelCall({ executionId: foreign.id, idempotencyKey: 'foreign' });
    await journal.appendPartBatch({
      executionId: foreign.id,
      modelCallId: other.id,
      parts: [{ partIndex: 0, type: 'text-delta', occurredAt: new Date(), payload: { text: 'FOREIGN' } }],
    });
    const before = await db.query('SELECT id,digest,partIndexStart,partIndexEnd FROM response_part_batch_entity ORDER BY rowid');
    const parts: any[] = [];
    await journal.visitCommittedConversationParts(trace.id, (part) => parts.push(part));
    expect(parts.map((part) => part.text)).toEqual(['FIRST', 'RETRY', 'LATE_FIRST']);
    expect(await db.query('SELECT id,digest,partIndexStart,partIndexEnd FROM response_part_batch_entity ORDER BY rowid')).toEqual(before);
    await db.query("UPDATE response_part_batch_entity SET digest='wrong' WHERE modelCallId=?", [retry.id]);
    await expect(journal.visitCommittedConversationParts(trace.id, () => {})).rejects.toThrow('COMMITTED_CONVERSATION_PREFIX_UNAVAILABLE');
  } finally {
    await db.destroy();
  }
});
test('cancelled pending prefix waits for real inflight SQLite commit and keeps its byte lease until settlement', async () => {
  const { db, journal, trace } = await fixture();
  try {
    const call = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'late-driver' });
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>((resolve) => (enter = resolve)),
      gate = new Promise<void>((resolve) => (release = resolve));
    const original = journal.appendPartBatch.bind(journal);
    journal.appendPartBatch = async (input) => {
      enter();
      await gate;
      return original(input);
    };
    const controller = new AbortController(),
      budget = new StreamResourceBudget(16384),
      buffer = new JournalPartBuffer(journal, trace.id, call.id, 1, 65536, { signal: controller.signal, budget });
    await buffer.append({ type: 'text-delta', text: 'COMMIT_AFTER_CANCEL' });
    await entered;
    await buffer.append({ type: 'text-delta', text: 'DROP_PENDING' });
    controller.abort(new Error('CANCEL_FIXTURE'));
    let settled = false;
    const settlement = buffer.settleFailure(new Error('CANCEL_FIXTURE')).then(() => (settled = true));
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(budget.snapshot().usedBytes).toBeGreaterThan(0);
    release();
    await settlement;
    expect(budget.snapshot().usedBytes).toBe(0);
    const parts: any[] = [];
    await journal.visitCommittedConversationParts(trace.id, (part) => parts.push(part));
    expect(parts.map((part) => part.text)).toEqual(['COMMIT_AFTER_CANCEL']);
    expect(buffer.snapshot().pendingParts).toBe(0);
  } finally {
    await db.destroy();
  }
});

test('committed legacy narrative uses the existing normalization contract and replay page credit survives until callback completion', async () => {
  const { replayStreamBudget, desktopStreamBudget } = await import('@/server/lilka/messages/domain/services/stream-resource-budget');
  const { narrativePartText } = await import('@/server/lilka/messages/domain/services/stream-part-coalescence');
  const { db, journal, trace } = await fixture();
  try {
    const call = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'legacy-narrative' });
    await journal.appendPartBatch({
      executionId: trace.id,
      modelCallId: call.id,
      parts: [{ partIndex: 0, type: 'text-delta', occurredAt: new Date(), payload: { textDelta: 'LEGACY_CONFIRMED' } }],
    });
    const before = replayStreamBudget.snapshot().usedBytes,
      globalBefore = desktopStreamBudget.snapshot().usedBytes;
    const text: string[] = [];
    await journal.visitCommittedConversationParts(trace.id, (part) => {
      expect(replayStreamBudget.snapshot().usedBytes).toBeGreaterThan(before);
      text.push(narrativePartText(part));
    });
    expect(text.join('')).toBe('LEGACY_CONFIRMED');
    expect(replayStreamBudget.snapshot().usedBytes).toBe(before);
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(globalBefore);
    await expect(
      journal.visitCommittedConversationParts(trace.id, () => {
        throw Error('CALLBACK_FAILURE');
      }),
    ).rejects.toThrow('CALLBACK_FAILURE');
    expect(replayStreamBudget.snapshot().usedBytes).toBe(before);
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(globalBefore);
  } finally {
    await db.destroy();
  }
});

test('small confirmed prefixes from 129 legitimate model calls do not fail because of a resident map threshold', async () => {
  const { db, journal, trace } = await fixture();
  try {
    for (let index = 0; index < 129; index++) {
      const call = await journal.startModelCall({ executionId: trace.id, idempotencyKey: `many-small-${index}`, phase: index ? 'retry' : 'initial' });
      await journal.appendPartBatch({
        executionId: trace.id,
        modelCallId: call.id,
        parts: [{ partIndex: 0, type: 'text-delta', occurredAt: new Date(), payload: { text: `${index},` } }],
      });
    }
    const text: string[] = [];
    await journal.visitCommittedConversationParts(trace.id, (part) => text.push(String(part.text)));
    expect(text.join('')).toBe(Array.from({ length: 129 }, (_, index) => `${index},`).join(''));
  } finally {
    await db.destroy();
  }
});

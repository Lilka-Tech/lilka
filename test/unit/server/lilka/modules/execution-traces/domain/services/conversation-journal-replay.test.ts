import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DataSource } from 'typeorm';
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

test('conversation replay uses real SQLite run scope and rejects foreign epochs while late commits remain readable', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'lilka-conversation-replay-'));
  const db = await new DataSource({ type: 'sqlite', database: path.join(directory, 'journal.sqlite'), entities, synchronize: true }).initialize();
  try {
    const journal = journalFor(db),
      runId = randomUUID(),
      otherRun = randomUUID();
    const repo = db.getRepository(ExecutionTraceEntity);
    const trace = await repo.save({
      generationRunId: runId,
      conversationId: randomUUID(),
      projectId: randomUUID(),
      kind: 'conversation',
      status: 'running',
      schemaVersion: 2,
    });
    const foreign = await repo.save({
      generationRunId: otherRun,
      conversationId: randomUUID(),
      projectId: randomUUID(),
      kind: 'conversation',
      status: 'running',
      schemaVersion: 2,
    });
    const call = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'real-conversation' });
    const buffer = new JournalPartBuffer(journal, trace.id, call.id);
    await buffer.append({ type: 'text-delta', text: 'A' });
    expect((await journal.readTaskParts({ generationRunId: runId })).events).toHaveLength(0);
    await buffer.append({ type: 'text-delta', text: 'B' });
    await buffer.flush();
    const first = await journal.readTaskParts({ generationRunId: runId });
    expect(first.events.map((e) => e.payload.text).join('')).toBe('AB');
    expect(first.events[0].taskId).toBe(runId);
    const cursor = first.events.at(-1)!.cursor;
    const input = { generationRunId: runId, executionId: cursor.executionId, afterSequence: cursor.sequence, afterPartIndex: cursor.partIndex };
    expect((await journal.readTaskParts(input)).events).toHaveLength(0);
    await buffer.append({ type: 'text-delta', text: 'C' });
    await buffer.flush();
    expect((await journal.readTaskParts(input)).events.map((e) => e.payload.text)).toEqual(['C']);
    await expect(journal.readTaskParts({ generationRunId: runId, executionId: foreign.id })).rejects.toThrow('Invalid journal replay epoch');
    await expect(journal.readTaskParts({ generationRunId: otherRun, executionId: trace.id })).rejects.toThrow('Invalid journal replay epoch');
    await expect(journal.readTaskParts({ generationRunId: runId, taskId: randomUUID() })).rejects.toThrow('Exactly one');
    await expect(journal.readTaskParts({})).rejects.toThrow('Exactly one');
    expect((await journal.readTaskParts({ generationRunId: otherRun })).events).toHaveLength(0);
    await journal.closeModelCall(call.id, 'completed');
    await repo.update(trace.id, { status: 'completed' });
    const terminal = await journal.readTaskParts({
      ...input,
      afterPartIndex: undefined,
      afterSequence: (await journal.readTaskParts(input)).events[0].sequence,
    });
    expect(terminal.events).toHaveLength(0);
    expect(terminal.terminal).toBe(true);
  } finally {
    await db.destroy();
    await rm(directory, { recursive: true, force: true });
  }
});

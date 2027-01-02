import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

const absentRepository = {
  findOne: async () => null,
  findBy: async () => [],
  find: async () => [],
  update: async () => undefined,
};

describe('ExecutionJournalService', () => {
  it('reconciles concurrent model calls and batches from independent SQLite connections', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'lilka-journal-concurrency-'));
    const database = join(directory, 'journal.db');
    const entities = [ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity, ResponsePartBatchEntity];
    const first = await new DataSource({ type: 'sqlite', database, entities, synchronize: true }).initialize();
    const second = await new DataSource({ type: 'sqlite', database, entities, synchronize: false }).initialize();
    try {
      await first.query('PRAGMA busy_timeout = 2000');
      await second.query('PRAGMA busy_timeout = 2000');
      const traceRepository = first.getRepository(ExecutionTraceEntity);
      const trace = await traceRepository.save(
        traceRepository.create({ projectId: randomUUID(), conversationId: randomUUID(), kind: 'conversation', status: 'running', schemaVersion: 2 }),
      );
      const createJournal = (dataSource: DataSource) => {
        const redaction = new TraceRedactionService();
        const traceService = new ExecutionTraceService(
          createPinoLoggerMock() as never,
          dataSource.getRepository(ExecutionTraceEntity),
          dataSource.getRepository(TraceEventEntity),
          absentRepository as never,
          absentRepository as never,
          absentRepository as never,
          absentRepository as never,
          redaction,
          undefined,
          dataSource,
        );
        return new ExecutionJournalService(
          dataSource.getRepository(ExecutionModelCallEntity),
          dataSource.getRepository(ResponsePartBatchEntity),
          traceService,
          redaction,
          dataSource,
        );
      };
      const journals = [createJournal(first), createJournal(second)];
      const calls = await Promise.all(
        journals.map((journal, index) => journal.startModelCall({ executionId: trace.id, idempotencyKey: `concurrent:${index}`, backendAttempt: index + 1 })),
      );
      await Promise.all(
        calls.map(async (call, index) => {
          const journal = journals[index];
          await journal.markModelCallSent(call.id);
          await journal.appendPartBatch({
            executionId: trace.id,
            modelCallId: call.id,
            parts: [{ partId: `${call.id}:0`, partIndex: 0, type: 'text-delta', occurredAt: new Date(), payload: { text: `${index}` } }],
          });
          await journal.closeModelCall(call.id, 'completed');
        }),
      );
      const preparationFailure = await journals[0].startModelCall({ executionId: trace.id, idempotencyKey: 'preflight-budget' });
      await journals[0].closeModelCall(preparationFailure.id, 'failed', { error: { name: 'LilkaContextPreparationError' } });

      expect(await first.getRepository(ExecutionModelCallEntity).count()).toBe(3);
      expect(await first.getRepository(ResponsePartBatchEntity).count()).toBe(2);
      const events = await first.getRepository(TraceEventEntity).find({ order: { sequence: 'ASC' } });
      expect(events.map((event) => event.sequence)).toEqual(Array.from({ length: 10 }, (_, index) => index + 1));
      expect(events.at(-1)).toMatchObject({ type: 'lilka.generation.preparation.failed', source: 'system' });
    } finally {
      await Promise.all([first.destroy(), second.destroy()]);
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('journals an ACP tool call replayed under the same toolCallId without violating UNIQUE(traceId, sourceReference)', async () => {
    const dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity, ResponsePartBatchEntity],
      synchronize: true,
    }).initialize();
    try {
      const redaction = new TraceRedactionService();
      const traceService = new ExecutionTraceService(
        createPinoLoggerMock() as never,
        dataSource.getRepository(ExecutionTraceEntity),
        dataSource.getRepository(TraceEventEntity),
        absentRepository as never,
        absentRepository as never,
        absentRepository as never,
        absentRepository as never,
        redaction,
        undefined,
        dataSource,
      );
      const journal = new ExecutionJournalService(
        dataSource.getRepository(ExecutionModelCallEntity),
        dataSource.getRepository(ResponsePartBatchEntity),
        traceService,
        redaction,
        dataSource,
      );
      const traceRepository = dataSource.getRepository(ExecutionTraceEntity);
      const trace = await traceRepository.save(
        traceRepository.create({ projectId: randomUUID(), conversationId: randomUUID(), kind: 'conversation', status: 'running', schemaVersion: 2 }),
      );
      const call = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'acp:1', backendAttempt: 1 });
      await journal.markModelCallSent(call.id);

      // ACP emits `tool_call` then `tool_call_update`, both mapped to a
      // `tool-call` chunk carrying the identical toolCallId. The journal must
      // record them without violating UNIQUE(traceId, sourceReference).
      const toolCallId = 'tool-abc';
      await journal.appendPartBatch({
        executionId: trace.id,
        modelCallId: call.id,
        parts: [
          {
            partId: `${call.id}:0`,
            partIndex: 0,
            type: 'tool-call',
            occurredAt: new Date(),
            toolCallId,
            payload: { type: 'tool-call', toolCallId, toolName: 'read' },
          },
          {
            partId: `${call.id}:1`,
            partIndex: 1,
            type: 'tool-call',
            occurredAt: new Date(),
            toolCallId,
            payload: { type: 'tool-call', toolCallId, toolName: 'read', input: { path: 'a.ts' } },
          },
        ],
      });
      await journal.appendPartBatch({
        executionId: trace.id,
        modelCallId: call.id,
        parts: [
          {
            partId: `${call.id}:2`,
            partIndex: 2,
            type: 'tool-result',
            occurredAt: new Date(),
            toolCallId,
            payload: {
              type: 'tool-result',
              toolCallId,
              toolName: 'read',
              output: { ok: false, errorCode: 'AX_TIMEOUT', error: 'timed out', token: 'synthetic-private' },
            },
          },
        ],
      });
      await journal.closeModelCall(call.id, 'completed');
      const failures = await dataSource.getRepository(TraceEventEntity).find({ where: { traceId: trace.id, type: 'tool.call.failed' } });
      expect(failures).toHaveLength(1);
      expect(failures[0]).toMatchObject({ toolCallId, status: 'failed' });
      expect(JSON.stringify(failures[0].payload)).not.toContain('synthetic-private');
      expect((failures[0].payload as any).output.errorCode).toBe('AX_TIMEOUT');

      const toolStartedEvents = await dataSource.getRepository(TraceEventEntity).find({ where: { traceId: trace.id, type: 'tool.call.started' } });
      expect(toolStartedEvents).toHaveLength(2);
      expect(toolStartedEvents.every((event) => event.toolCallId === toolCallId)).toBe(true);
      // sourceReference must be unique so the write never hits the constraint.
      expect(new Set(toolStartedEvents.map((event) => event.sourceReference)).size).toBe(2);
    } finally {
      await dataSource.destroy();
    }
  });

  it('journals an ACP tool call replayed under the same toolCallId across separate flushes', async () => {
    const dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity, ResponsePartBatchEntity],
      synchronize: true,
    }).initialize();
    try {
      const redaction = new TraceRedactionService();
      const traceService = new ExecutionTraceService(
        createPinoLoggerMock() as never,
        dataSource.getRepository(ExecutionTraceEntity),
        dataSource.getRepository(TraceEventEntity),
        absentRepository as never,
        absentRepository as never,
        absentRepository as never,
        absentRepository as never,
        redaction,
        undefined,
        dataSource,
      );
      const journal = new ExecutionJournalService(
        dataSource.getRepository(ExecutionModelCallEntity),
        dataSource.getRepository(ResponsePartBatchEntity),
        traceService,
        redaction,
        dataSource,
      );
      const traceRepository = dataSource.getRepository(ExecutionTraceEntity);
      const trace = await traceRepository.save(
        traceRepository.create({ projectId: randomUUID(), conversationId: randomUUID(), kind: 'conversation', status: 'running', schemaVersion: 2 }),
      );
      const call = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'acp:1', backendAttempt: 1 });
      await journal.markModelCallSent(call.id);

      const toolCallId = 'tool-abc';
      // The JournalPartBuffer flushes on every tool boundary, so `tool_call` and
      // its later `tool_call_update` land in DISTINCT committed transactions.
      await journal.appendPartBatch({
        executionId: trace.id,
        modelCallId: call.id,
        parts: [
          {
            partId: `${call.id}:0`,
            partIndex: 0,
            type: 'tool-call',
            occurredAt: new Date(),
            toolCallId,
            payload: { type: 'tool-call', toolCallId, toolName: 'read' },
          },
        ],
      });
      await journal.appendPartBatch({
        executionId: trace.id,
        modelCallId: call.id,
        parts: [
          {
            partId: `${call.id}:1`,
            partIndex: 1,
            type: 'tool-call',
            occurredAt: new Date(),
            toolCallId,
            payload: { type: 'tool-call', toolCallId, toolName: 'read', input: { path: 'a.ts' } },
          },
        ],
      });
      await journal.closeModelCall(call.id, 'completed');

      const toolStartedEvents = await dataSource.getRepository(TraceEventEntity).find({ where: { traceId: trace.id, type: 'tool.call.started' } });
      expect(toolStartedEvents).toHaveLength(2);
      expect(toolStartedEvents.every((event) => event.toolCallId === toolCallId)).toBe(true);
      expect(new Set(toolStartedEvents.map((event) => event.sourceReference)).size).toBe(2);
    } finally {
      await dataSource.destroy();
    }
  });

  it('pages, searches, filters, totals and exports explicit events consistently in SQLite', async () => {
    const dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity, ResponsePartBatchEntity],
      synchronize: true,
    }).initialize();
    try {
      const traces = dataSource.getRepository(ExecutionTraceEntity);
      const eventRepository = dataSource.getRepository(TraceEventEntity);
      const projectId = randomUUID();
      const trace = await traces.save(
        traces.create({ projectId, kind: 'conversation', conversationId: randomUUID(), status: 'running', schemaVersion: 2, lastEventSequence: 0 }),
      );
      await eventRepository.save(
        Array.from({ length: 520 }, (_, index) =>
          eventRepository.create({
            traceId: trace.id,
            sequence: index + 1,
            type: index === 519 ? 'tool.call.completed' : 'response.text',
            payloadVersion: 2,
            payload: { text: index === 519 ? 'needle-tail' : `part-${index}` },
            occurredAt: new Date(),
            ingestedAt: new Date(),
          }),
        ),
      );
      await traces.update(trace.id, { lastEventSequence: 520 });
      const service = new ExecutionTraceService(
        createPinoLoggerMock() as never,
        traces,
        eventRepository,
        absentRepository as never,
        absentRepository as never,
        absentRepository as never,
        absentRepository as never,
        new TraceRedactionService(),
        undefined,
        dataSource,
      );

      const startedAt = performance.now();
      const firstPage = await service.listEvents({ projectId, executionId: trace.id, afterSequence: 0, limit: 200 });
      expect(firstPage?.events).toHaveLength(200);
      expect(firstPage?.hasMore).toBe(true);
      await eventRepository.save(
        eventRepository.create({
          traceId: trace.id,
          sequence: 521,
          type: 'response.text',
          payloadVersion: 2,
          payload: { text: 'concurrent-tail' },
          occurredAt: new Date(),
          ingestedAt: new Date(),
        }),
      );
      await traces.update(trace.id, { lastEventSequence: 521 });
      const secondPage = await service.listEvents({ projectId, executionId: trace.id, afterSequence: firstPage!.nextAfterSequence, limit: 200 });
      const thirdPage = await service.listEvents({ projectId, executionId: trace.id, afterSequence: secondPage!.nextAfterSequence, limit: 200 });
      const sequences = [...firstPage!.events, ...secondPage!.events, ...thirdPage!.events].map((event) => event.sequence);
      expect(sequences).toEqual(Array.from({ length: 521 }, (_, index) => index + 1));
      expect(new Set(sequences).size).toBe(521);
      expect(performance.now() - startedAt).toBeLessThan(2_000);

      const filtered = await service.listEvents({ projectId, executionId: trace.id, category: 'tool', search: 'needle-tail', limit: 20 });
      expect(filtered).toMatchObject({ totalCount: 1, latestSequence: 521, gapDetected: false });
      expect(filtered?.events[0]?.sequence).toBe(520);
      const exported = await service.exportEvents({ projectId, executionId: trace.id, eventIds: [filtered!.events[0].id] });
      const document = JSON.parse(exported!.content);
      expect(document.events[0].sequence).toBe(520);
      expect(document.manifest).toMatchObject({ maxEvents: 500, limited: false, omittedCount: 0, redactionPolicy: 'trace-redaction-v2' });
    } finally {
      await dataSource.destroy();
    }
  });

  it('discovers every run through cursor pages beyond the first 100', async () => {
    const dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity, ResponsePartBatchEntity],
      synchronize: true,
    }).initialize();
    try {
      const traces = dataSource.getRepository(ExecutionTraceEntity);
      const projectId = randomUUID();
      const conversationId = randomUUID();
      for (let index = 0; index < 125; index += 1) {
        await traces.save(traces.create({ projectId, conversationId, kind: 'conversation', status: 'completed', schemaVersion: 2 }));
      }
      const service = new ExecutionTraceService(
        createPinoLoggerMock() as never,
        traces,
        dataSource.getRepository(TraceEventEntity),
        absentRepository as never,
        absentRepository as never,
        absentRepository as never,
        absentRepository as never,
        new TraceRedactionService(),
        undefined,
        dataSource,
      );
      const first = await service.listRuns({ projectId, conversationId, limit: 50 });
      const second = await service.listRuns({ projectId, conversationId, cursor: first.nextCursor ?? undefined, limit: 50 });
      const third = await service.listRuns({ projectId, conversationId, cursor: second.nextCursor ?? undefined, limit: 50 });
      const ids = [...first.runs, ...second.runs, ...third.runs].map((run) => run.id);
      expect(first.totalCount).toBe(125);
      expect(ids).toHaveLength(125);
      expect(new Set(ids).size).toBe(125);
      expect(third.nextCursor).toBeNull();
    } finally {
      await dataSource.destroy();
    }
  });

  it('persists causal model lifecycle and idempotent redacted part batches across a restart', async () => {
    const dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity, ResponsePartBatchEntity],
      synchronize: true,
    }).initialize();
    try {
      const traceRepository = dataSource.getRepository(ExecutionTraceEntity);
      const eventRepository = dataSource.getRepository(TraceEventEntity);
      const taskId = randomUUID();
      const trace = await traceRepository.save(
        traceRepository.create({
          projectId: randomUUID(),
          kind: 'task',
          taskId,
          status: 'running',
          schemaVersion: 2,
          lastEventSequence: 0,
          startedAt: new Date(),
        }),
      );
      const redaction = new TraceRedactionService();
      const traceService = new ExecutionTraceService(
        createPinoLoggerMock() as never,
        traceRepository,
        eventRepository,
        absentRepository as never,
        absentRepository as never,
        absentRepository as never,
        absentRepository as never,
        redaction,
        undefined,
        dataSource,
      );
      const journal = new ExecutionJournalService(
        dataSource.getRepository(ExecutionModelCallEntity),
        dataSource.getRepository(ResponsePartBatchEntity),
        traceService,
        redaction,
        dataSource,
      );
      const attemptId = randomUUID();
      const stepVisitId = randomUUID();
      const stepId = randomUUID();
      const call = await journal.startModelCall({
        executionId: trace.id,
        idempotencyKey: 'turn-1:model-1',
        attemptId,
        stepId,
        stepVisitId,
        phase: 'initial',
        providerKind: 'local',
        modelId: 'qwen',
      });
      await journal.markModelCallSent(call.id);
      const parts = [{ partIndex: 0, type: 'reasoning-delta', occurredAt: new Date(), payload: { text: 'safe', authorization: 'Bearer secret-value' } }];
      const first = await journal.appendPartBatch({ executionId: trace.id, modelCallId: call.id, parts });
      const replay = await journal.appendPartBatch({ executionId: trace.id, modelCallId: call.id, parts });
      await journal.closeModelCall(call.id, 'completed', {
        finishReason: 'stop',
        usage: { inputTokens: 120, outputTokens: 30, totalTokens: 150, costUsd: 0.004 },
      });
      const nudgeCall = await journal.startModelCall({
        executionId: trace.id,
        idempotencyKey: 'turn-1:model-nudge',
        attemptId,
        stepId,
        stepVisitId,
        phase: 'protocol_nudge',
        providerKind: 'local',
        modelId: 'qwen',
      });
      await journal.markModelCallSent(nudgeCall.id);
      await journal.appendPartBatch({
        executionId: trace.id,
        modelCallId: nudgeCall.id,
        parts: [{ partIndex: 0, type: 'text-delta', occurredAt: new Date(), payload: { text: 'routed' } }],
      });
      await journal.closeModelCall(nudgeCall.id, 'completed', { finishReason: 'tool-calls' });

      expect(replay?.id).toBe(first?.id);
      expect(first?.body).not.toContain('secret-value');
      expect(first).not.toHaveProperty('canonicalBody');
      expect(replay).not.toHaveProperty('canonicalBody');
      expect(await dataSource.getRepository(ResponsePartBatchEntity).findOneByOrFail({ id: first!.id })).not.toHaveProperty('canonicalBody');
      const [canonical] = await dataSource.query('SELECT canonicalBody,canonicalDigest,canonicalByteLength FROM response_part_batch_entity WHERE id=?', [
        first!.id,
      ]);
      expect(canonical.canonicalBody).toContain('secret-value');
      expect(canonical.canonicalByteLength).toBe(Buffer.byteLength(canonical.canonicalBody));
      const rawParts: unknown[] = [];
      await journal.visitCommittedConversationParts(trace.id, (part) => rawParts.push(part), { canonical: true });
      expect(rawParts[0]).toMatchObject({ authorization: 'Bearer secret-value' });
      await dataSource.query('UPDATE response_part_batch_entity SET canonicalDigest=? WHERE id=?', ['bad', first!.id]);
      await expect(journal.appendPartBatch({ executionId: trace.id, modelCallId: call.id, parts })).rejects.toThrow('Conflicting canonical response batch');
      await dataSource.query('UPDATE response_part_batch_entity SET canonicalDigest=? WHERE id=?', [canonical.canonicalDigest, first!.id]);
      const lifecycleEvents = await eventRepository.find({ where: { traceId: trace.id }, order: { sequence: 'ASC' } });
      expect(lifecycleEvents.map((event) => event.sequence)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect(lifecycleEvents.every((event) => event.attemptId === attemptId && event.stepVisitId === stepVisitId && event.stepId === stepId)).toBe(true);
      expect(await dataSource.getRepository(ExecutionModelCallEntity).findOneByOrFail({ id: call.id })).toMatchObject({
        usage: { inputTokens: 120, outputTokens: 30, totalTokens: 150, costUsd: 0.004 },
      });
      expect((await dataSource.getRepository(ExecutionModelCallEntity).find({ order: { preparedAt: 'ASC' } })).map((item) => item.phase)).toEqual([
        'initial',
        'protocol_nudge',
      ]);
      expect((await traceRepository.findOneByOrFail({ id: trace.id })).lastEventSequence).toBe(8);
      const durableReplay = await journal.readTaskParts({ taskId, afterSequence: 0 });
      expect(durableReplay).toMatchObject({ executionId: trace.id, terminal: false, gap: false });
      expect(durableReplay.events).toHaveLength(2);
      expect(durableReplay.events[0]).toMatchObject({ executionId: trace.id, taskId, payload: { type: 'reasoning-delta', text: 'safe' } });
      const responseEvent = await eventRepository.findOneByOrFail({ type: 'response.part' });
      const detail = await traceService.getEventDetail({ projectId: trace.projectId, executionId: trace.id, eventId: responseEvent.id });
      expect(detail?.responseBatch).toMatchObject({ bodyState: 'available', partIndexStart: 0, partIndexEnd: 0 });
      expect(JSON.stringify(detail?.responseBatch?.body)).toContain('safe');
      expect(JSON.stringify(detail?.responseBatch?.body)).not.toContain('secret-value');
      const exported = await traceService.exportEvents({ projectId: trace.projectId, executionId: trace.id, eventIds: [responseEvent.id] });
      const exportDocument = JSON.parse(exported!.content);
      expect(exportDocument.assemblyManifest.responseBatches[0]).toMatchObject({ bodyIncluded: true, bodyState: 'available' });
      expect(JSON.stringify(exportDocument.assemblyManifest.responseBatches[0].body)).toContain('safe');
      expect(JSON.stringify(exportDocument)).not.toContain('secret-value');
      expect(exportDocument.assemblyManifest.snapshots).toEqual([]);
      expect(await traceService.getEventDetail({ projectId: randomUUID(), executionId: trace.id, eventId: responseEvent.id })).toBeNull();
    } finally {
      await dataSource.destroy();
    }
  });

  it('rejects gaps, overlapping ranges, conflicting replay bodies and terminal conflicts', async () => {
    const dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity, ResponsePartBatchEntity],
      synchronize: true,
    }).initialize();
    try {
      const traces = dataSource.getRepository(ExecutionTraceEntity);
      const events = dataSource.getRepository(TraceEventEntity);
      const trace = await traces.save(
        traces.create({
          projectId: randomUUID(),
          kind: 'conversation',
          conversationId: randomUUID(),
          status: 'running',
          schemaVersion: 2,
          lastEventSequence: 0,
        }),
      );
      const redaction = new TraceRedactionService();
      const traceService = new ExecutionTraceService(
        createPinoLoggerMock() as never,
        traces,
        events,
        absentRepository as never,
        absentRepository as never,
        absentRepository as never,
        absentRepository as never,
        redaction,
        undefined,
        dataSource,
      );
      const journal = new ExecutionJournalService(
        dataSource.getRepository(ExecutionModelCallEntity),
        dataSource.getRepository(ResponsePartBatchEntity),
        traceService,
        redaction,
        dataSource,
      );
      const call = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'strict' });
      const part = (partIndex: number, payload: unknown = { text: 'a' }) => ({
        partId: `p${partIndex}`,
        partIndex,
        type: 'text-delta',
        occurredAt: new Date(),
        payload,
      });
      await expect(journal.appendPartBatch({ executionId: trace.id, modelCallId: call.id, parts: [part(1)] })).rejects.toThrow('gap');
      await journal.appendPartBatch({ executionId: trace.id, modelCallId: call.id, parts: [part(0)] });
      await expect(journal.appendPartBatch({ executionId: trace.id, modelCallId: call.id, parts: [part(0, { text: 'different' })] })).rejects.toThrow(
        'Conflicting',
      );
      await journal.closeModelCall(call.id, 'completed');
      await expect(journal.closeModelCall(call.id, 'failed')).rejects.toThrow('already terminal');
    } finally {
      await dataSource.destroy();
    }
  });

  it('persists incremental step usage without closing the model call and ignores late updates after close', async () => {
    const dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity, ResponsePartBatchEntity],
      synchronize: true,
    }).initialize();
    try {
      const traces = dataSource.getRepository(ExecutionTraceEntity);
      const events = dataSource.getRepository(TraceEventEntity);
      const trace = await traces.save(
        traces.create({
          projectId: randomUUID(),
          kind: 'conversation',
          conversationId: randomUUID(),
          status: 'running',
          schemaVersion: 2,
          lastEventSequence: 0,
        }),
      );
      const redaction = new TraceRedactionService();
      const traceService = new ExecutionTraceService(
        createPinoLoggerMock() as never,
        traces,
        events,
        absentRepository as never,
        absentRepository as never,
        absentRepository as never,
        absentRepository as never,
        redaction,
        undefined,
        dataSource,
      );
      const journal = new ExecutionJournalService(
        dataSource.getRepository(ExecutionModelCallEntity),
        dataSource.getRepository(ResponsePartBatchEntity),
        traceService,
        redaction,
        dataSource,
      );

      const call = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'incremental-usage:1' });
      await journal.markModelCallSent(call.id);
      await journal.recordStepUsage(call.id, { inputTokens: 1_500, outputTokens: 100, totalTokens: 1_600, firstStepInputTokens: 1_500 });

      const afterStep1 = await journal.getModelCall(call.id);
      expect(afterStep1.status).toBe('sent');
      expect(afterStep1.usage).toEqual({ inputTokens: 1_500, outputTokens: 100, totalTokens: 1_600, firstStepInputTokens: 1_500 });

      await journal.recordStepUsage(call.id, { inputTokens: 4_200, outputTokens: 350, totalTokens: 4_550, firstStepInputTokens: 1_500 });
      const afterStep2 = await journal.getModelCall(call.id);
      expect(afterStep2.status).toBe('sent');
      expect(afterStep2.usage).toEqual({ inputTokens: 4_200, outputTokens: 350, totalTokens: 4_550, firstStepInputTokens: 1_500 });

      await journal.closeModelCall(call.id, 'cancelled', {
        usage: { inputTokens: 4_200, outputTokens: 350, totalTokens: 4_550, firstStepInputTokens: 1_500 },
      });
      await journal.recordStepUsage(call.id, { inputTokens: 999_999, outputTokens: 1 });
      const afterClose = await journal.getModelCall(call.id);
      expect(afterClose.status).toBe('cancelled');
      expect(afterClose.usage).toEqual({ inputTokens: 4_200, outputTokens: 350, totalTokens: 4_550, firstStepInputTokens: 1_500 });
    } finally {
      await dataSource.destroy();
    }
  });
});

import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { materializeJournalHistory } from '@/server/lilka/messages/domain/services/journal-history-materializer';
import { JournalTranscriptRetention } from '@/server/lilka/messages/domain/services/journal-transcript-retention';
import { JournalTranscriptSourceService } from '@/server/lilka/messages/domain/services/journal-transcript-source.service';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { DEFAULT_JOURNAL_PART_MAX_BYTES, JournalPartBuffer } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { pruneStreamChunk } from '@/server/lilka/tools/domain/services/tool-output-pruner';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { desktopStreamBudget, journalStreamBudget } from '@/server/shared/helpers/http/stream-resource-budget';
import type { StoredStreamPart } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { createLilkaSqliteDataSource } from '../../../../../../../shared/lilka-sqlite-test-db';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const absent = { findOne: async () => null, find: async () => [], findBy: async () => [], update: async () => undefined };

describe('JournalTranscriptSourceService', () => {
  it('strips acp-commands and other ephemeral parts during capture so persisted streamParts stays tiny without triggering presentation.detailAvailable', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'lilka-journal-source-'));
    const db = await createLilkaSqliteDataSource()
      .setOptions({ database: path.join(directory, 'journal.sqlite') })
      .initialize();

    try {
      const logger = createPinoLoggerMock() as any;
      const redaction = new TraceRedactionService();
      const traces = new ExecutionTraceService(
        logger,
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
      const sources = new JournalTranscriptSourceService(db, journal);
      const messagesRepo = new MessagesRepositoryAdapter(db.getRepository(MessageEntity), logger);

      const principalId = randomUUID() as UUID;
      const runId = randomUUID() as UUID;
      const conversation = await db.getRepository(ConversationEntity).save({
        title: 'ACP slash commands test',
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
      });
      await db.getRepository(MessageEntity).save({
        conversationId: conversation.id,
        role: MessageRole.USER,
        content: [{ type: 'text', text: 'hello' }],
        actorUserId: principalId,
        generationRunId: runId,
      });

      const trace = await db.getRepository(ExecutionTraceEntity).save({
        generationRunId: runId,
        conversationId: conversation.id,
        principalId,
        kind: 'conversation',
        status: 'running',
        schemaVersion: 2,
      });
      const call = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'acp-capture-call' });
      const buffer = new JournalPartBuffer(journal, trace.id, call.id);

      // Simulate a ~40 KB acp-commands part that somehow landed in the journal alongside normal text deltas.
      const commands = Array.from({ length: 180 }, (_, index) => ({
        name: `skill-command-${index}`,
        description: `Command description payload ${'x'.repeat(170)} #${index}`,
        inputHint: '<args>',
      }));
      expect(Buffer.byteLength(JSON.stringify(commands))).toBeGreaterThan(38_000);

      await buffer.append({ type: 'acp-commands', commands });
      await buffer.append({ type: 'text-delta', text: 'Hello ' });
      await buffer.append({ type: 'text-delta', text: 'from ACP!' });
      await buffer.append({ type: 'context-usage', usedTokens: 1200, contextWindow: 128000, source: 'acp' });
      await buffer.append({ type: 'finish', finishReason: 'stop' });
      await buffer.flush();

      let adoptedParts: unknown;
      const captured = await sources.capture(
        trace.id,
        { ownerKind: 'conversation', conversationId: conversation.id, generationRunId: runId, principalId },
        (value) => {
          adoptedParts = value.streamParts;
        },
      );

      expect(captured.text).toBe('Hello from ACP!');
      expect(captured.streamParts).toEqual([{ type: 'text-delta', text: 'Hello from ACP!' }]);
      expect(adoptedParts).toEqual(captured.streamParts);
      expect(Buffer.byteLength(JSON.stringify(captured.streamParts))).toBeLessThan(256);

      // Persist the captured assistant message and verify history page projection does NOT mark presentation.detailAvailable.
      await messagesRepo.createAssistantConversationMessage(
        conversation.id,
        {
          text: captured.text,
          streamParts: captured.streamParts,
        },
        principalId,
        runId,
      );
      const page = await messagesRepo.findHistoryPageByConversationId(conversation.id, { limit: 20 });
      const assistant = page.messages.find((message) => message.role === MessageRole.ASSISTANT);
      expect(assistant).toBeDefined();
      expect(assistant?.content).toBe('Hello from ACP!');
      expect(assistant?.streamParts).toEqual([{ type: 'text-delta', text: 'Hello from ACP!' }]);
      expect(assistant?.presentation).toBeUndefined();
    } finally {
      await db.destroy();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('handles 240 KiB batches, 580 KiB pruned tool outputs, replay, externalized capture, and Turn-2 materialization without TransportCapacityError', async () => {
    const baselineDesktop = desktopStreamBudget.snapshot().usedBytes;
    const baselineJournal = journalStreamBudget.snapshot().usedBytes;
    const directory = await mkdtemp(path.join(tmpdir(), 'lilka-journal-g1-'));
    const db = await createLilkaSqliteDataSource()
      .setOptions({ database: path.join(directory, 'journal.sqlite') })
      .initialize();

    try {
      const logger = createPinoLoggerMock() as any;
      const redaction = new TraceRedactionService();
      const traces = new ExecutionTraceService(
        logger,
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
      const sources = new JournalTranscriptSourceService(db, journal);
      const messagesRepo = new MessagesRepositoryAdapter(db.getRepository(MessageEntity), logger);

      const principalId = randomUUID() as UUID;
      const runId = randomUUID() as UUID;
      const conversation = await db.getRepository(ConversationEntity).save({
        title: 'OCaml GC large tool output regression',
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
      });
      await db.getRepository(MessageEntity).save({
        conversationId: conversation.id,
        role: MessageRole.USER,
        content: [{ type: 'text', text: 'Fix OCaml GC bug' }],
        actorUserId: principalId,
        generationRunId: runId,
      });

      const trace = await db.getRepository(ExecutionTraceEntity).save({
        generationRunId: runId,
        conversationId: conversation.id,
        principalId,
        kind: 'conversation',
        status: 'running',
        schemaVersion: 2,
      });
      const call = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'ocaml-gc-call' });
      const buffer = new JournalPartBuffer(journal, trace.id, call.id, 16, DEFAULT_JOURNAL_PART_MAX_BYTES);

      // 1) Two ~118 KiB parts packed into one ~238 KiB batch (<= 256 KiB) must NOT throw TransportCapacityError in appendPartBatch.
      const largeCodeModeResult = pruneStreamChunk({
        type: 'code-mode-tool-result' as const,
        parentToolCallId: 'exec-big',
        toolCallId: 'code-1',
        toolName: 'execute_tool',
        output: { stdout: 'runtime/major_gc.c | 2231 +++\n'.repeat(20_000), stderr: '', exitCode: 0 },
        status: 'done' as const,
      });
      const largeToolResult = pruneStreamChunk({
        type: 'tool-result' as const,
        toolCallId: 'exec-big',
        toolName: 'execute',
        output: { stdout: 'runtime/major_gc.c | 2231 +++\n'.repeat(20_000), stderr: '', exitCode: 0 },
      });
      await buffer.append(largeCodeModeResult as never);
      await buffer.append(largeToolResult as never);

      // 2) Oversized file_write tool-call input + 4 additional ~118 KiB tool-result chunks (> 512 KiB total).
      await buffer.append(
        pruneStreamChunk({
          type: 'tool-call' as const,
          toolCallId: 'write-big',
          toolName: 'file_write',
          input: { path: 'runtime/major_gc.c', content: '/* gc patch */\n'.repeat(25_000) },
        }) as never,
      );
      for (let i = 0; i < 4; i += 1) {
        await buffer.append(
          pruneStreamChunk({
            type: 'tool-result' as const,
            toolCallId: `step-${i}`,
            toolName: 'execute',
            output: { output: `git log --stat #${i}\n${'asmcomp/cmm.ml | 350 ++\n'.repeat(25_000)}`, exitCode: 0 },
          }) as never,
        );
      }
      await buffer.append({ type: 'text-delta', text: 'Patched OCaml GC successfully.' });
      await buffer.flush();

      // Verify a single canonical batch > 200 KiB was genuinely written and is readable by live replay + canonical capture.
      const batches = await db.query('SELECT byteLength, canonicalByteLength FROM response_part_batch_entity WHERE executionId=? ORDER BY rowid', [trace.id]);
      expect(batches.some((row: { canonicalByteLength: number }) => row.canonicalByteLength > 200 * 1024)).toBe(true);

      const replayed = await journal.readTaskParts({ generationRunId: runId });
      expect(replayed.events.length).toBeGreaterThan(0);

      // Capture externalized transcript reference (uses visitCommittedConversationParts on >64 KiB batches).
      const captured = await sources.capture(
        trace.id,
        { ownerKind: 'conversation', conversationId: conversation.id, generationRunId: runId, principalId },
        () => undefined,
      );
      expect(captured.text).toBe('Patched OCaml GC successfully.');
      expect(captured.streamParts).toEqual([
        {
          type: 'journal-transcript-reference',
          version: 1,
          executionId: trace.id,
          throughSequence: expect.any(Number),
          ownerKind: 'conversation',
        },
      ]);

      // Persist assistant message with the journal reference and materialize it on Turn 2.
      const savedAssistant = await messagesRepo.createAssistantConversationMessage(
        conversation.id,
        {
          text: captured.text,
          streamParts: captured.streamParts,
          journalTranscriptAnchor: captured.anchor ?? undefined,
        },
        principalId,
        runId,
        {
          executionId: trace.id,
          modelCallId: call.id,
        },
      );
      await journal.correlateMessage(call.id, savedAssistant.id);
      await journal.closeModelCall(call.id, 'completed');

      const contextOwner = new ContextSourceOwner();
      try {
        const materialized = await materializeJournalHistory(db.manager, [savedAssistant], contextOwner);
        expect(materialized).toHaveLength(1);
        expect(materialized[0]?.streamParts?.length).toBe(8);
        expect(materialized[0]?.streamParts?.at(-1)).toMatchObject({ type: 'text-delta', text: 'Patched OCaml GC successfully.' });
      } finally {
        contextOwner.close();
      }
    } finally {
      await db.destroy();
      await rm(directory, { recursive: true, force: true });
    }
    expect(journalStreamBudget.snapshot().usedBytes).toBe(baselineJournal);
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(baselineDesktop);
  });
});

describe('JournalTranscriptRetention oversized non-control safety', () => {
  it('externalizes cleanly instead of throwing TransportCapacityError on oversized non-control parts both before and after externalization', () => {
    const baseline = desktopStreamBudget.snapshot().usedBytes;
    const retention = new JournalTranscriptRetention();
    const parts: StoredStreamPart[] = [];
    try {
      // Oversized >1.2 MiB non-control part arriving BEFORE externalization triggers clean externalization, not TransportCapacityError.
      retention.append(parts, { type: 'start-step', huge: 'X'.repeat(1_200_000) } as unknown as StoredStreamPart);
      expect(retention.externalized).toBe(true);
      expect(parts).toHaveLength(0);

      // Oversized >2 MiB non-control part arriving AFTER externalization returns immediately in O(1).
      retention.append(parts, { type: 'start-step', huge: 'Y'.repeat(2_000_000) } as unknown as StoredStreamPart);
      expect(parts).toHaveLength(0);

      // Oversized execute_tools and code-mode parts are non-control and externalize cleanly.
      retention.append(parts, {
        type: 'tool-result',
        toolCallId: 'exec-tools-big',
        toolName: 'execute_tools',
        output: { stdout: 'Z'.repeat(1_500_000) },
      } as unknown as StoredStreamPart);
      retention.append(parts, {
        type: 'code-mode-tool-result',
        parentToolCallId: 'exec-tools-big',
        toolCallId: 'nested-1',
        toolName: 'file_read',
        output: { content: 'W'.repeat(1_500_000) },
      } as unknown as StoredStreamPart);
      expect(parts).toHaveLength(0);
      expect(retention.hasSemanticOutput).toBe(true);

      // Control parts remain retained after externalization, and accessor traps still fail closed.
      retention.append(parts, { type: 'error', error: 'visible control error' } as StoredStreamPart);
      expect(parts).toHaveLength(1);
      const accessorTrap: Record<string, unknown> = { type: 'error' };
      Object.defineProperty(accessorTrap, 'error', {
        enumerable: true,
        get() {
          throw new Error('ACCESSOR_MUST_NOT_RUN');
        },
      });
      expect(() => retention.append(parts, accessorTrap as StoredStreamPart)).toThrow('Accessor transport value');
    } finally {
      retention.clear();
    }
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
  });

  it('handles 10,000 small streaming reasoning-delta and text-delta chunks without throwing JOURNAL_TRANSCRIPT_WORKING_SET_CAPACITY', () => {
    const baseline = desktopStreamBudget.snapshot().usedBytes;
    const retention = new JournalTranscriptRetention();
    const parts: StoredStreamPart[] = [];
    try {
      for (let i = 0; i < 8_000; i += 1) {
        retention.append(parts, { type: 'reasoning-delta', text: 'step analysis ' } as StoredStreamPart);
      }
      for (let i = 0; i < 2_000; i += 1) {
        retention.append(parts, { type: 'text-delta', text: 'final plan ' } as StoredStreamPart);
      }
      expect(retention.externalized).toBe(true);
      expect(retention.hasSemanticOutput).toBe(true);
      // 2,000 * 11 UTF-8 bytes * 2 = ~44 KB, far below the 8 MiB working-set limit
      expect(retention.snapshot().retainedBytes).toBeLessThan(256 * 1024);
    } finally {
      retention.clear();
    }
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
  });

  it('stream-coalesces >10,000 small reasoning/text delta parts in materializeForContext without CONTEXT_SOURCE_CAPACITY', async () => {
    const baselineDesktop = desktopStreamBudget.snapshot().usedBytes;
    const directory = await mkdtemp(path.join(tmpdir(), 'lilka-journal-coalesce-'));
    const db = await createLilkaSqliteDataSource()
      .setOptions({ database: path.join(directory, 'journal.sqlite') })
      .initialize();

    try {
      const logger = createPinoLoggerMock() as any;
      const redaction = new TraceRedactionService();
      const traces = new ExecutionTraceService(
        logger,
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
      const sources = new JournalTranscriptSourceService(db, journal);

      const principalId = randomUUID() as UUID;
      const runId = randomUUID() as UUID;
      const conversation = await db.getRepository(ConversationEntity).save({
        title: 'Long reasoning turn coalesce test',
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
      });
      await db.getRepository(MessageEntity).save({
        conversationId: conversation.id,
        role: MessageRole.USER,
        content: [{ type: 'text', text: 'optimize kernel' }],
        actorUserId: principalId,
        generationRunId: runId,
      });
      const trace = await db.getRepository(ExecutionTraceEntity).save({
        generationRunId: runId,
        conversationId: conversation.id,
        principalId,
        kind: 'conversation',
        status: 'running',
        schemaVersion: 2,
      });
      const call = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'long-think-call' });
      const buffer = new JournalPartBuffer(journal, trace.id, call.id, 256, DEFAULT_JOURNAL_PART_MAX_BYTES);

      for (let i = 0; i < 10_500; i += 1) {
        await buffer.append({ type: 'reasoning-delta', text: 'think ' });
      }
      await buffer.append({ type: 'tool-call', toolCallId: 'tc-1', toolName: 'file_read', input: { path: 'a.metal' } });
      await buffer.append({ type: 'tool-result', toolCallId: 'tc-1', toolName: 'file_read', output: { ok: true } });
      await buffer.append({ type: 'text-delta', text: 'Applied patch cleanly.' });
      await buffer.flush();

      const owner = new ContextSourceOwner();
      try {
        const materialized = await sources.materializeForContext(
          trace.id,
          { ownerKind: 'conversation', conversationId: conversation.id, generationRunId: runId, principalId },
          owner,
        );
        expect(materialized.length).toBeLessThan(10);
        expect(materialized.some((p) => p.type === 'tool-call' && p.toolCallId === 'tc-1')).toBe(true);
        expect(materialized.some((p) => p.type === 'tool-result' && p.toolCallId === 'tc-1')).toBe(true);
        expect(materialized.some((p) => p.type === 'text-delta' && String((p as { text?: string }).text).includes('Applied patch cleanly.'))).toBe(true);
      } finally {
        owner.close();
      }
      expect(desktopStreamBudget.snapshot().usedBytes).toBe(baselineDesktop);
    } finally {
      await db.destroy();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

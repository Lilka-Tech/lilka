import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { JournalTranscriptSourceService } from '@/server/lilka/messages/domain/services/journal-transcript-source.service';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { JournalPartBuffer } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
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
});

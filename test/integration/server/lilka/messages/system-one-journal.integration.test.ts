import { afterAll, afterEach, beforeAll, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { ResponsePartBatchEntity } from '@/server/lilka/execution-traces/domain/entities/response-part-batch.entity';
import { ExecutionTracesModule } from '@/server/lilka/execution-traces/execution-traces.module';
import { AssistantStreamCollectorService } from '@/server/lilka/messages/domain/services/assistant-stream-collector.service';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { SystemOneChatAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-chat.adapter';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { createTestApp } from '../setup';

const legacyPreset = createSystemOneGraphPreset;

const originalFetch = globalThis.fetch;
let app: any;
let journal: ExecutionJournalService;
let traces: ExecutionTraceService;
let database: DataSource;

beforeAll(async () => {
  ({ app } = await createTestApp([ExecutionTracesModule]));
  journal = app.get(ExecutionJournalService);
  traces = app.get(ExecutionTraceService);
  database = app.get(DataSource);
}, 30_000);
afterEach(() => {
  globalThis.fetch = originalFetch;
});
afterAll(async () => {
  await app?.close();
});

function normalChat(effect: () => unknown, projectId: string, conversationId: string) {
  const model = {
    id: crypto.randomUUID(),
    name: 'jev-latest',
    interactionKind: 'choice',
    provider: { name: 'typesafe', apiKey: 'test-key', baseUrl: 'https://api.typesafe.ai' },
  };
  let saved: any;
  let linked: any;
  const adapter = new SystemOneChatAdapter(
    { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
    { buildToolSet: async () => ({ package_version: { description: 'Read package version', inputSchema: {}, execute: effect } }) } as any,
    {} as any,
    {} as any,
  );
  const useCase = new GenerateConversationStreamUseCase(
    { parse: (text: string) => [{ type: 'text', text }] } as any,
    {
      generateStream: () => {
        throw new Error('generative path selected');
      },
    } as any,
    {} as any,
    { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000, defaultTimeout: 30_000 }) } as any,
    {
      findHistoryByConversationId: async () => [],
      findContextHistoryByConversationId: async () => [],
      createUserConversationMessage: async () => ({ id: crypto.randomUUID(), role: 'user', createdAt: new Date() }),
      createAssistantConversationMessage: async (_id: string, generation: any) => {
        saved = generation;
        return { id: crypto.randomUUID(), role: 'assistant', createdAt: new Date() };
      },
      updateMessage: async (_id: string, patch: any) => {
        linked = patch;
      },
    } as any,
    {
      queryAgentById: async () => ({
        id: 'agent-1',
        name: 'Agent',
        model,
        defaultResponses: [],
        decisionGraph: legacyPreset(),
        systemPrompt: 'Use tools',
        resolvedExecutionSequence: [{ type: 'model', entity: model }],
      }),
    } as any,
    {
      queryById: async () => ({ id: conversationId, projectId }),
      touch: async () => ({ id: conversationId, kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId }),
    } as any,
    { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
    { resolve: async () => [] } as any,
    new AssistantStreamCollectorService(),
    { execute: async () => ({ history: [], excluded: [] }) } as any,
    { buildContext: async () => ({}) } as any,
    { get: () => null } as any,
    { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
    {} as any,
    { hasPending: () => false, cancelPending: () => undefined } as any,
    { isPaused: () => false, clear: () => undefined } as any,
    new FallbackContinuationService(),
    { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
    { listProjectWorktrees: async () => ({ repositories: [], workspacePath: '/tmp' }) } as any,
    traces,
    journal,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    adapter,
  );
  return { useCase, result: () => ({ saved, linked }), model };
}

describe('System One ordinary chat journal', () => {
  for (const failure of [false, true]) {
    it(`${failure ? 'failed' : 'successful'} Tool persists correlated call, outcome and lifecycle`, async () => {
      const projectId = crypto.randomUUID();
      const conversationId = crypto.randomUUID();
      const runId = crypto.randomUUID();
      let choices = 0;
      globalThis.fetch = (async (_url: string | URL | Request, options?: RequestInit) => {
        const request = JSON.parse(String(options?.body));
        const id =
          choices++ === 0
            ? 'tools:search'
            : choices === 2
              ? 'tools:execute:package_version'
              : failure
                ? 'blocked'
                : Object.keys(request.questions.next_action.criteria).find((candidate) => candidate.startsWith('result:'));
        return Response.json({ answers: { next_action: { type: 'choice', choice: id } } });
      }) as typeof fetch;
      const chat = normalChat(
        () => {
          if (failure) throw new Error('disk failed');
          return 'NestJS 11';
        },
        projectId,
        conversationId,
      );
      const chunks: any[] = [];
      for await (const chunk of chat.useCase.execute({
        conversationId: conversationId as any,
        agentId: 'agent-1' as any,
        projectId: projectId as any,
        generationRunId: runId as any,
        userPrompt: 'Qual versão?',
      }))
        chunks.push(chunk);
      const callChunk = chunks.find((part) => part.type === 'tool-call');
      const outcomeChunk = chunks.find((part) => part.type === (failure ? 'tool-error' : 'tool-result'));
      expect(outcomeChunk.toolCallId).toBe(callChunk.toolCallId);
      const execution = await traces.ensureConversationTrace({ projectId, conversationId, generationRunId: runId });
      const events = await traces.listEvents({ projectId, executionId: execution.id, types: ['tool.before', failure ? 'tool.error' : 'tool.after'] });
      expect(events?.events.map((event) => [event.type, event.toolCallId, event.modelCallId])).toEqual([
        ['tool.before', callChunk.toolCallId, chat.result().linked.modelCallId],
        [failure ? 'tool.error' : 'tool.after', callChunk.toolCallId, chat.result().linked.modelCallId],
      ]);
      const batches = await database.getRepository(ResponsePartBatchEntity).find({ where: { executionId: execution.id }, order: { createdAt: 'ASC' } });
      const parts = batches.flatMap((batch) => JSON.parse(batch.body) as Array<{ type: string; toolCallId: string; payload: any }>);
      const journalCall = parts.find((part) => part.type === 'tool-call');
      const journalOutcome = parts.find((part) => part.type === (failure ? 'tool-error' : 'tool-result'));
      expect(journalCall?.toolCallId).toBe(callChunk.toolCallId);
      expect(journalOutcome?.toolCallId).toBe(callChunk.toolCallId);
      expect(journalOutcome?.payload).toMatchObject(failure ? { error: 'disk failed' } : { output: 'NestJS 11' });
      expect(batches.every((batch) => batch.modelCallId === chat.result().linked.modelCallId)).toBe(true);
      expect(chat.result().saved.text).toBe(failure ? 'Não foi possível atender ao pedido com as Tools disponíveis.' : 'NestJS 11');
    });
  }
});

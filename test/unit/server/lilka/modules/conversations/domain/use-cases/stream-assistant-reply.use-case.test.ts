import { describe, expect, it } from 'bun:test';
import { AssistantStreamCollectorService } from '@/server/lilka/messages/domain/services/assistant-stream-collector.service';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { collectGeneratorResult } from '../../../../../../../utils/collect-generator-result';

function createLogger() {
  return { setContext: () => {}, info: () => {}, warn: () => {}, error: () => {} } as any;
}

function createStreamCollector() {
  return new AssistantStreamCollectorService();
}

function createMemoryContext() {
  return { buildContext: async () => '' } as any;
}

function _createFireEventTrigger() {
  return { execute: async () => ({}) } as any;
}

function createCapabilityResolver() {
  return { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any;
}

function createModuleRef() {
  return { get: () => null, resolve: async () => null } as any;
}

function createAcpWarmSession() {
  return { ensure: async () => null, release: async () => {}, heartbeat: async () => {}, releaseAcquire: () => {} } as any;
}

function createAcpUserPromptCoordinator() {
  return { hasPending: () => false, cancelPending: () => undefined } as any;
}

function agentWithModel(extra: Record<string, unknown> = {}) {
  const model = { id: 'model-1', name: 'test-model' };
  return { id: 'agent-1', model, resolvedExecutionSequence: [{ type: 'model', id: model.id, entity: model }], ...extra };
}

describe('GenerateConversationStreamUseCase', () => {
  it('sends conversation history and persists user and assistant messages', async () => {
    let capturedHistory: any[] = [];
    const persisted: string[] = [];

    const useCase = new GenerateConversationStreamUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      {
        generateStream: function* (data: any) {
          capturedHistory = data.history;
          yield { type: 'text-delta', text: 'done' } as any;
          return { text: 'done', streamParts: [] };
        },
      } as any,
      { generateStream: function* () {} } as any,
      { getOrCreateDefault: async () => ({ defaultTemperature: 0 }) } as any,
      {
        findHistoryByConversationId: async () => [{ id: 'm-1', role: 'user', content: 'old' }],
        findContextHistoryByConversationId: async () => [{ id: 'm-1', role: 'user', content: 'old' }],
        createUserConversationMessage: async () => persisted.push('user'),
        createAssistantConversationMessage: async () => persisted.push('assistant'),
        updateMessage: async () => ({}),
      } as any,
      { queryAgentById: async () => agentWithModel() } as any,
      {
        queryById: async () => ({ id: 'conversation-1', kind: 'agent', targetId: 'agent-1', projectId: null }),
        touch: async () => ({ id: 'conversation-1' }),
      } as any,
      { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      createStreamCollector(),
      { execute: async (opts: any) => ({ history: opts.history ?? [], excluded: [] }) } as any,
      createMemoryContext(),
      createModuleRef(),
      createCapabilityResolver(),
      createAcpWarmSession(),
      createAcpUserPromptCoordinator(),
      new StreamIdlePauseTracker(),
      new FallbackContinuationService(),
      createLogger(),
    );

    const { result } = await collectGeneratorResult(
      useCase.execute({
        conversationId: 'conversation-1' as any,
        userPrompt: 'test',
        agentId: 'agent-1' as any,
      }),
    );

    expect(result).toBe('done');
    expect(capturedHistory).toEqual([{ id: 'm-1', role: 'user', content: 'old' }]);
    expect(persisted).toEqual(['user', 'assistant']);
  });

  it('creates a conversation when no conversation id is provided', async () => {
    let createdConversationInput: any;
    const useCase = new GenerateConversationStreamUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      {
        generateStream: function* () {
          yield { type: 'text-delta', text: 'created' } as any;
          return { text: 'created', streamParts: [] };
        },
      } as any,
      { generateStream: function* () {} } as any,
      { getOrCreateDefault: async () => ({ defaultTemperature: 0 }) } as any,
      {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({}),
        createAssistantConversationMessage: async () => ({}),
        updateMessage: async () => ({}),
      } as any,
      { queryAgentById: async () => agentWithModel({ name: 'Assistente Geral' }) } as any,
      {
        create: async (input: any) => {
          createdConversationInput = input;
          return { id: 'created-conversation' };
        },
        queryById: async () => ({ id: 'created-conversation', kind: 'agent', targetId: 'agent-1', projectId: null }),
        touch: async () => ({ id: 'created-conversation' }),
      } as any,
      { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      createStreamCollector(),
      { execute: async (opts: any) => ({ history: opts.history ?? [], excluded: [] }) } as any,
      createMemoryContext(),
      createModuleRef(),
      createCapabilityResolver(),
      createAcpWarmSession(),
      createAcpUserPromptCoordinator(),
      new StreamIdlePauseTracker(),
      new FallbackContinuationService(),
      createLogger(),
    );

    const { chunks, result } = await collectGeneratorResult(
      useCase.execute({
        userPrompt: 'new conversation',
        agentId: 'agent-1' as any,
      }),
    );

    expect(chunks[0]).toEqual({ type: 'conversation-created', conversationId: 'created-conversation' });
    expect(chunks[1]).toEqual({ type: 'generation-progress', phase: 'preparing' });
    expect(chunks).toContainEqual({ type: 'generation-progress', phase: 'waiting-provider' });
    expect(chunks).toContainEqual({ type: 'generation-progress', phase: 'finalizing' });
    expect(createdConversationInput).toMatchObject({ targetId: 'agent-1', targetName: 'Assistente Geral' });
    expect(result).toBe('created');
  });

  it('persists partial assistant text when the stream fails after deltas', async () => {
    const persistedAssistantTexts: string[] = [];
    const useCase = new GenerateConversationStreamUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      {
        generateStream: async function* () {
          yield { type: 'text-delta', text: 'partial' } as any;
          throw new Error('stream failed');
        },
      } as any,
      { generateStream: function* () {} } as any,
      { getOrCreateDefault: async () => ({ defaultTemperature: 0 }) } as any,
      {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({}),
        createAssistantConversationMessage: async (_conversationId: string, result: any) => {
          persistedAssistantTexts.push(result.text);
          return { id: 'partial-assistant-message' };
        },
        updateMessage: async () => ({}),
      } as any,
      { queryAgentById: async () => agentWithModel() } as any,
      {
        queryById: async () => ({ id: 'conversation-1', kind: 'agent', targetId: 'agent-1', projectId: null }),
        touch: async () => ({ id: 'conversation-1' }),
      } as any,
      { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      createStreamCollector(),
      { execute: async (opts: any) => ({ history: opts.history ?? [], excluded: [] }) } as any,
      createMemoryContext(),
      createModuleRef(),
      createCapabilityResolver(),
      createAcpWarmSession(),
      createAcpUserPromptCoordinator(),
      new StreamIdlePauseTracker(),
      new FallbackContinuationService(),
      createLogger(),
    );

    await expect(
      collectGeneratorResult(
        useCase.execute({
          conversationId: 'conversation-1' as any,
          userPrompt: 'test',
          agentId: 'agent-1' as any,
        }),
      ),
    ).rejects.toThrow('stream failed');

    expect(persistedAssistantTexts).toEqual(['partial']);
  });
});

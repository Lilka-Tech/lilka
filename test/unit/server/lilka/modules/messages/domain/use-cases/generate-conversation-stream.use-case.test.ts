import { describe, expect, it } from 'bun:test';
import { ConversationContextHookService } from '@/server/lilka/messages/domain/services/conversation-context-hook.service';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { StreamIdleTimeoutError } from '@/server/lilka/messages/domain/services/stream-idle-timeout';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { DiagnosticStorageQuotaError } from '@/server/lilka/messages/journal/application/services/diagnostic-storage-budget';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { StreamCapacityError } from '@/server/shared/helpers/http/stream-resource-budget';
import { GenerationUnsupportedError } from '@/server/shared/modules/ai/generation-execution-policy';

function createLogger() {
  return { setContext: () => {}, info: () => {}, warn: () => {}, error: () => {}, debug: () => {}, trace: () => {} } as any;
}

function createModuleRef() {
  return { get: () => null, resolve: async () => null } as any;
}

function createAcpWarmSession() {
  return {
    ensure: async () => null,
    release: async () => {},
    heartbeat: async () => {},
    acquire: () => {
      throw new Error('unavailable');
    },
    releaseAcquire: () => {},
    invalidate: () => {},
  } as any;
}

function createAcpUserPromptCoordinator() {
  return { hasPending: () => false, cancelPending: () => undefined } as any;
}

function createStreamIdlePauseTracker() {
  return new StreamIdlePauseTracker();
}

function createFallbackContinuation() {
  return new FallbackContinuationService();
}

describe('GenerateConversationStreamUseCase', () => {
  it('rejects a resumed child engine or depth that violates inherited boundaries before any message or provider call', async () => {
    for (const scenario of ['denied', 'external-engine', 'depth'] as const) {
      const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
      useCase.agentService = {
        queryAgentById: async () => ({
          id: 'child-agent',
          resolvedExecutionSequence: [{ type: scenario === 'external-engine' ? 'acp' : 'model', id: 'native-model' }],
        }),
      };
      const stream = useCase.execute({
        agentId: 'child-agent',
        userPrompt: 'Follow up',
        subagentExecutionContext: {
          currentDepth: scenario === 'depth' ? 3 : 2,
          maxDepth: 3,
          ancestorDeniedEngines: scenario === 'denied' ? [{ kind: 'model', id: 'native-model' }] : [],
        },
      });
      await expect(stream.next()).rejects.toThrow(
        scenario === 'denied' ? 'SUBAGENT_ANCESTOR_ENGINE_DENIED' : scenario === 'depth' ? 'SUBAGENT_MAX_DEPTH' : 'SUBAGENT_NATIVE_ENGINE_REQUIRED',
      );
    }
  });
  it('adds original/effective prompt and applied Command provenance to the journal snapshot', async () => {
    let captured: any;
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.executionTraces = { captureConversationContext: async (_traceId: string, input: any) => (captured = input) };

    await useCase.captureConversationTraceContext('trace-1', { requestMetadata: { provider: 'test' } }, {}, {}, '', {
      originalPrompt: '/deploy api',
      prompt: 'TARGET=api',
      parts: [],
      explicitSkills: [],
      fileMentions: [],
      appliedCommandProvenance: { commandId: 'command-1', projectId: 'project-1', name: 'deploy', templateHash: 'abc123' },
    });

    expect(captured.context.requestMetadata).toMatchObject({
      provider: 'test',
      prompt: { original: '/deploy api', effective: 'TARGET=api' },
      appliedCommand: { commandId: 'command-1', projectId: 'project-1', name: 'deploy', templateHash: 'abc123' },
    });
  });

  it('treats an unexpectedly closed provider socket as retryable', () => {
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;

    expect(useCase.isRetryableError(new Error('The socket connection was closed unexpectedly.'), 'model')).toBe(true);
    expect(useCase.isRetryableError(new Error('server_error: Error from provider (Console): Upstream request failed: Endpoint is unavailable.'), 'model')).toBe(
      true,
    );
    expect(useCase.isRetryableError(new Error('unclassified provider failure'), 'model')).toBe(true);
  });

  it('fires the immediate agent-response event while preserving conversation-end compatibility', () => {
    const events: Array<{ type: TriggerType; projectId: string; context?: string }> = [];
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.moduleRef = {
      get: () => ({
        execute: async (event: { type: TriggerType; projectId: string; context?: string }) => {
          events.push(event);
        },
      }),
    };
    useCase.logger = createLogger();

    useCase.fireAgentResponseCompleteTriggers('conversation-1', 'project-1');

    expect(events.map((event) => event.type)).toEqual([TriggerType.AGENT_RESPONSE_COMPLETE, TriggerType.CONVERSATION_END]);
    expect(events[0]).toMatchObject({
      projectId: 'project-1',
      context: 'Agent response completed for conversation conversation-1.',
    });
  });

  for (const scenario of ['harness', 'acp-native', 'acp-native-on-model', 'quota-full', 'stream-capacity'] as const) {
    it(`preserves command origin and fallback policy: ${scenario}`, async () => {
      const conversationId = '00000000-0000-0000-0000-000000000040';
      const agentId = '00000000-0000-0000-0000-000000000041';
      const primaryModel = { id: 'model-primary', name: 'primary-model', contextWindow: 8192, provider: { name: 'primary-provider' } };
      const fallbackModel = { id: 'model-1', name: 'fallback-model', contextWindow: 8192, provider: { name: 'fallback-provider' } };
      const activeHistory = [{ id: 'history-1', role: 'user', content: [{ type: 'text', text: 'earlier context' }] }];
      const recomposedHistory = [{ id: 'bounded-1', role: 'assistant', content: [{ type: 'text', text: 'compacted context' }] }];
      let prepareCalls = 0;
      let modelCalls = 0;
      let capturedModelInput: any;
      let capturedAcpInput: any;
      let persistedUserMetadata: any;
      let persistedGeneration: any;

      const useCase = new GenerateConversationStreamUseCase(
        { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
        {
          generateStream: async function* (input: any) {
            modelCalls += 1;
            capturedModelInput = input;
            if (modelCalls === 1 && input.agent.model?.id === primaryModel.id) {
              yield { type: 'reasoning-delta', text: 'partial primary reasoning' } as any;
              if (scenario === 'quota-full') throw new DiagnosticStorageQuotaError();
              if (scenario === 'stream-capacity') throw new StreamCapacityError('fixture capacity exceeded');
              throw new Error('503 primary provider overloaded');
            }
            yield { type: 'text-delta', text: 'model-ok' } as any;
            return { text: 'model-ok', streamParts: [] };
          },
        } as any,
        {
          generateStream: async function* (input: any) {
            capturedAcpInput = input;
            if (input.abortSignal?.aborted) yield { type: 'text-delta', text: '' } as any;
            yield { type: 'reasoning-delta', text: 'partial primary reasoning' } as any;
            throw new Error('ACP process exited with code 1');
          },
        } as any,
        { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
        {
          findHistoryByConversationId: async () => activeHistory,
          findContextHistoryByConversationId: async () => activeHistory,
          createUserConversationMessage: async () => ({ id: 'message-1' }),
          updateMessage: async (_id: string, update: any) => {
            persistedUserMetadata = update.providerMetadata;
            return { id: 'message-1', ...update };
          },
          createAssistantConversationMessage: async (_conversationId: string, generation: any) => {
            persistedGeneration = generation;
            return {};
          },
        } as any,
        {
          queryAgentById: async () => ({
            id: agentId,
            name: scenario === 'acp-native' ? 'Standalone ACP' : 'Primary then fallback model',
            type: scenario === 'acp-native' ? AgentType.ACP : AgentType.INTERNAL,
            contextStrategy: 'compact',
            systemPrompt: 'system',
            model: scenario === 'acp-native' ? null : primaryModel,
            resolvedExecutionSequence:
              scenario === 'acp-native'
                ? [{ type: 'acp', entity: { name: 'acp-primary', command: 'fake-acp', args: [], envData: null } }]
                : scenario === 'acp-native-on-model'
                  ? [{ type: 'model', entity: fallbackModel }]
                  : [
                      { type: 'model', entity: primaryModel },
                      { type: 'model', entity: fallbackModel },
                    ],
          }),
        } as any,
        {
          queryById: async () => ({ id: conversationId }),
          touch: async () => ({ id: conversationId, kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId: null, updatedAt: new Date() }),
        } as any,
        {
          resolve: async (prompt: string) => ({
            originalPrompt: prompt,
            prompt: scenario === 'harness' ? 'TARGET=api' : prompt,
            parts: [],
            explicitSkills: [],
            fileMentions: [],
            appliedCommandProvenance: { commandId: 'command-1', projectId: 'project-1', name: 'deploy', templateHash: 'hash-1' },
          }),
        } as any,
        { resolve: async () => [] } as any,
        {
          forward: async function* (stream: AsyncIterable<any>) {
            let text = '';
            for await (const chunk of stream) {
              if (chunk.type === 'text-delta') text += chunk.text;
              yield chunk;
            }
            return { text, streamParts: [] };
          },
        } as any,
        {
          execute: async (input: any) => {
            prepareCalls += 1;
            expect(input.history).toEqual(activeHistory);
            expect(input.contextOverhead[0]).toBe('system');
            expect(input.contextOverhead[1]).toContain('remembered context');
            if (input.backend === 'model' && input.model === fallbackModel) {
              return { history: recomposedHistory, conversationContext: 'checkpoint', excluded: activeHistory };
            }
            return { history: activeHistory, excluded: [] };
          },
        } as any,
        {
          buildContext: async () => ({
            userMemory: { scopeType: 'user', scopeId: 'user-1', entries: [{ id: 'memory-1', title: 'Remembered', content: 'remembered context' }] },
          }),
        } as any,
        createModuleRef(),
        { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
        createAcpWarmSession(),
        createAcpUserPromptCoordinator(),
        createStreamIdlePauseTracker(),
        createFallbackContinuation(),
        createLogger(),
      );

      if (scenario === 'quota-full' || scenario === 'stream-capacity') {
        await expect(
          (async () => {
            for await (const _chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'fixture' })) {
            }
          })(),
        ).rejects.toThrow(scenario === 'quota-full' ? 'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED' : 'fixture capacity exceeded');
        expect(modelCalls).toBe(1);
        expect(prepareCalls).toBe(1);
        return;
      }

      if (scenario !== 'harness') {
        await expect(
          (async () => {
            for await (const _chunk of useCase.execute({
              conversationId: conversationId as any,
              agentId: agentId as any,
              userPrompt: '/deploy api',
              commandOrigin: 'acp-native',
              commandName: 'deploy',
            })) {
              /* drain */
            }
          })(),
        ).rejects.toThrow(scenario === 'acp-native-on-model' ? 'ACP' : 'ACP process exited');
        expect(capturedModelInput).toBeUndefined();
        if (scenario === 'acp-native') expect(capturedAcpInput.userPrompt).toBe('/deploy api');
        else expect(capturedAcpInput).toBeUndefined();
        return;
      }

      const chunks: any[] = [];
      const conversationMessage = {
        sourceConversationId: 'source-chat',
        sourceConversationTitle: 'Planejamento',
        targetConversationId: conversationId,
        targetConversationTitle: 'Execução',
        message: '/deploy api',
      };
      for await (const chunk of useCase.execute({
        conversationId: conversationId as any,
        agentId: agentId as any,
        userPrompt: '/deploy api',
        conversationMessage,
      })) {
        chunks.push(chunk);
      }

      expect(prepareCalls).toBe(2);
      expect(chunks).toContainEqual({ type: 'reasoning-delta', text: 'partial primary reasoning' });
      expect(chunks).toContainEqual(
        expect.objectContaining({
          type: 'provider-fallback',
          from: 'primary-provider / primary-model',
          to: 'fallback-provider / fallback-model',
          providerType: 'model',
          reason: '503 primary provider overloaded',
        }),
      );
      expect(capturedModelInput.history).toEqual(recomposedHistory);
      expect(capturedModelInput.parsedPrompt).toEqual([{ type: 'text', text: 'TARGET=api' }]);
      expect(persistedUserMetadata).toEqual({
        conversationMessage,
        command: { commandId: 'command-1', projectId: 'project-1', name: 'deploy', templateHash: 'hash-1' },
        originalPrompt: '/deploy api',
        effectivePrompt: 'TARGET=api',
      });
      expect(capturedModelInput.conversationContext).toBe('checkpoint');
      expect(capturedModelInput.memoryContext.userMemory.entries[0].content).toBe('remembered context');
      expect(capturedModelInput.agent.fallbackModels).toEqual([]);
      expect(persistedGeneration.providerMetadata.agent).toEqual({ id: agentId, name: 'Primary then fallback model' });
      expect(persistedGeneration.providerMetadata.fallbackEvents).toEqual([
        {
          type: 'provider-fallback',
          from: 'primary-provider / primary-model',
          to: 'fallback-provider / fallback-model',
          providerType: 'model',
          reason: '503 primary provider overloaded',
          hadToolActivity: false,
          continuationPartsCount: 0,
        },
      ]);
    });
  }

  it('never falls back from a failing ACP engine and never falls back from a failing model to an ACP entry', async () => {
    const conversationId = '00000000-0000-0000-0000-000000000045';
    const agentId = '00000000-0000-0000-0000-000000000046';
    const model = { id: 'model-1', name: 'primary-model', contextWindow: 8192, provider: { name: 'primary-provider' } };

    for (const direction of ['acp-to-model', 'model-to-acp'] as const) {
      let acpCalls = 0;
      let modelCalls = 0;
      const useCase = new GenerateConversationStreamUseCase(
        { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
        {
          // biome-ignore lint/correctness/useYield: fixture fails before yielding.
          generateStream: async function* () {
            modelCalls += 1;
            throw new Error('503 model unavailable');
          },
        } as any,
        {
          // biome-ignore lint/correctness/useYield: fixture fails before yielding.
          generateStream: async function* () {
            acpCalls += 1;
            throw new Error('ACP process exited with code 1');
          },
        } as any,
        { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
        {
          findHistoryByConversationId: async () => [],
          findContextHistoryByConversationId: async () => [],
          createUserConversationMessage: async () => ({ id: 'message-1' }),
          createAssistantConversationMessage: async () => ({}),
        } as any,
        {
          queryAgentById: async () => ({
            id: agentId,
            name: direction,
            type: direction === 'acp-to-model' ? AgentType.ACP : AgentType.INTERNAL,
            resolvedExecutionSequence:
              direction === 'acp-to-model'
                ? [
                    { type: 'acp', id: 'acp-1', entity: { id: 'acp-1', name: 'acp-primary', command: 'fake-acp', args: [], envData: null } },
                    { type: 'model', id: model.id, entity: model },
                  ]
                : [
                    { type: 'model', id: model.id, entity: model },
                    { type: 'acp', id: 'acp-1', entity: { id: 'acp-1', name: 'acp-fallback', command: 'fake-acp', args: [], envData: null } },
                  ],
          }),
        } as any,
        {
          queryById: async () => ({ id: conversationId }),
          touch: async () => ({ id: conversationId, kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId: null, updatedAt: new Date() }),
        } as any,
        { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
        { resolve: async () => [] } as any,
        {
          forward: async function* (stream: AsyncIterable<any>) {
            for await (const chunk of stream) yield chunk;
            return { text: '', streamParts: [] };
          },
        } as any,
        { execute: async () => ({ history: [], excluded: [] }) } as any,
        { buildContext: async () => ({}) } as any,
        createModuleRef(),
        { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
        createAcpWarmSession(),
        createAcpUserPromptCoordinator(),
        createStreamIdlePauseTracker(),
        createFallbackContinuation(),
        createLogger(),
      );

      await expect(
        (async () => {
          for await (const _chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'test' })) {
          }
        })(),
      ).rejects.toThrow(direction === 'acp-to-model' ? 'ACP process exited' : '503 model unavailable');

      if (direction === 'acp-to-model') {
        expect(acpCalls).toBe(1);
        expect(modelCalls).toBe(0);
      } else {
        expect(modelCalls).toBe(1);
        expect(acpCalls).toBe(0);
      }
    }
  });

  it('hands off partial tool activity to the fallback model after a primary model idle timeout', async () => {
    const conversationId = '00000000-0000-0000-0000-000000000050';
    const agentId = '00000000-0000-0000-0000-000000000051';
    const primaryModel = { id: 'model-primary', name: 'primary-model', contextWindow: 8192, provider: { name: 'primary-provider' } };
    const model = { id: 'model-1', name: 'fallback-model', contextWindow: 8192, provider: { name: 'fallback-provider' } };
    const activeHistory = [{ id: 'history-1', role: 'user', content: [{ type: 'text', text: 'transcribe video' }] }];
    const recomposedHistory = [{ id: 'bounded-1', role: 'assistant', content: [{ type: 'text', text: 'compacted context' }] }];
    let capturedModelInput: any;
    let modelCalls = 0;

    const useCase = new GenerateConversationStreamUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      {
        generateStream: async function* (input: any) {
          modelCalls += 1;
          if (modelCalls === 1) {
            yield { type: 'tool-call', toolCallId: 'call-1', toolName: 'run_shell', input: { command: 'ffprobe -i video.mp4' } } as any;
            throw new StreamIdleTimeoutError('primary-provider / primary-model', 180_000, 'idle', new Date());
          }
          capturedModelInput = input;
          yield { type: 'text-delta', text: 'model-ok' } as any;
          return { text: 'model-ok', streamParts: [] };
        },
      } as any,
      {} as any,
      { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000, defaultTimeout: 180_000 }) } as any,
      {
        findHistoryByConversationId: async () => activeHistory,
        findContextHistoryByConversationId: async () => activeHistory,
        createUserConversationMessage: async () => ({ id: 'message-1' }),
        createAssistantConversationMessage: async () => ({ id: 'assistant-1' }),
        updateMessage: async () => ({ id: 'assistant-1' }),
      } as any,
      {
        queryAgentById: async () => ({
          id: agentId,
          name: 'Primary then fallback model',
          type: AgentType.INTERNAL,
          contextStrategy: 'compact',
          systemPrompt: 'system',
          model: primaryModel,
          resolvedExecutionSequence: [
            { type: 'model', entity: primaryModel },
            { type: 'model', entity: model },
          ],
        }),
      } as any,
      {
        queryById: async () => ({ id: conversationId }),
        touch: async () => ({ id: conversationId, kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId: null, updatedAt: new Date() }),
      } as any,
      { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      {
        forward: async function* (stream: AsyncIterable<any>, onChunk?: (chunk: any) => Promise<void> | void, onText?: (text: string) => void) {
          let text = '';
          for await (const chunk of stream) {
            await onChunk?.(chunk);
            if (chunk.type === 'text-delta') text += chunk.text;
            if (chunk.type === 'text-delta' && onText) onText(chunk.text);
            yield chunk;
          }
          return { text, streamParts: [] };
        },
      } as any,
      {
        execute: async (input: any) => {
          if (input.backend === 'model' && input.model === model) {
            return { history: recomposedHistory, conversationContext: 'checkpoint', excluded: activeHistory };
          }
          return { history: activeHistory, excluded: [] };
        },
      } as any,
      { buildContext: async () => ({ userMemory: { scopeType: 'user', scopeId: 'user-1', entries: [] } }) } as any,
      createModuleRef(),
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      createAcpWarmSession(),
      createAcpUserPromptCoordinator(),
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      createLogger(),
    );

    const chunks: any[] = [];
    for await (const chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'transcribe' })) {
      chunks.push(chunk);
    }

    expect(chunks).toContainEqual(
      expect.objectContaining({
        type: 'provider-fallback',
        from: 'primary-provider / primary-model',
        to: 'fallback-provider / fallback-model',
        hadToolActivity: true,
        continuationPartsCount: 1,
      }),
    );
    expect(capturedModelInput.history).toEqual(recomposedHistory);
    expect(capturedModelInput.conversationContext).toContain('Execution parts:');
    expect(capturedModelInput.conversationContext).toContain('checkpoint');
  });

  it('touches an existing conversation before persisting the new user message', async () => {
    const events: string[] = [];
    const conversationId = '00000000-0000-0000-0000-000000000001';
    const agentId = '00000000-0000-0000-0000-000000000002';

    const useCase = new GenerateConversationStreamUseCase(
      /* userPromptParser */ { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      /* aiContract */ {
        generateStream: async function* () {
          yield { type: 'text-delta', text: 'ok' } as any;
          return { text: 'ok', streamParts: [] };
        },
      } as any,
      /* acpStream */ {} as any,
      /* userSettingsService */ { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      /* messagesRepository */ {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => {
          events.push('user-message');
          return {};
        },
        createAssistantConversationMessage: async () => ({}),
      } as any,
      /* agentService */ {
        queryAgentById: async () => ({
          id: agentId,
          name: 'Agent',
          type: AgentType.USER,
          resolvedExecutionSequence: [{ type: 'model', id: 'model-1', entity: { id: 'model-1', name: 'test-model' } }],
        }),
      } as any,
      /* conversationService */ {
        queryById: async () => ({ id: conversationId }),
        touch: async () => {
          events.push('touch');
          return {
            id: conversationId,
            kind: ConversationKind.AGENT,
            surface: ConversationSurface.CHAT,
            projectId: null,
            updatedAt: new Date(),
          };
        },
      } as any,
      /* promptDirectiveResolver */ { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      /* localAttachmentResolver */ { resolve: async () => [] } as any,
      /* streamCollector */ {
        forward: async function* (stream: AsyncIterable<any>) {
          let text = '';
          for await (const chunk of stream) {
            if (chunk.type === 'text-delta') text += chunk.text;
            yield chunk;
          }
          return { text, streamParts: [] };
        },
      } as any,
      /* prepareConversationContext */ { execute: async () => ({ history: [], excluded: [] }) } as any,
      /* memoryContext */ { buildContext: async () => ({}) } as any,
      /* moduleRef */ createModuleRef(),
      /* capabilityResolver */ { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      /* acpWarmSession */ createAcpWarmSession(),
      /* acpUserPromptCoordinator */ createAcpUserPromptCoordinator(),
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      /* logger */ createLogger(),
    );

    for await (const _chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'hello' })) {
      // Drain the stream.
    }

    expect(events.slice(0, 2)).toEqual(['touch', 'user-message']);
  });

  it('forwards configured Hook context to the ACP execution branch', async () => {
    const conversationId = '00000000-0000-0000-0000-000000000003';
    const agentId = '00000000-0000-0000-0000-000000000004';
    let capturedAcpStreamParams: any;
    let memoryContextBuildCalls = 0;

    const useCase = new GenerateConversationStreamUseCase(
      /* userPromptParser */ { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      /* aiContract */ { generateStream: async function* () {} } as any,
      /* acpStream */ {
        generateStream: async function* (params: any) {
          capturedAcpStreamParams = params;
          yield { type: 'text-delta', text: 'acp-ok' } as any;
          return { text: 'acp-ok', streamParts: [] };
        },
      } as any,
      /* userSettingsService */ { getOrCreateDefault: async () => ({ id: 'local-settings-1', activeAccountId: null, defaultMaxTokens: 1000 }) } as any,
      /* messagesRepository */ {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({}),
        createAssistantConversationMessage: async () => ({}),
      } as any,
      /* agentService */ {
        queryAgentById: async () => ({
          id: agentId,
          name: 'ACP Agent',
          type: AgentType.ACP,
          resolvedExecutionSequence: [{ type: 'acp', id: 'acp-1', entity: { id: 'acp-1', name: 'ACP', command: 'codex-acp' } }],
        }),
      } as any,
      /* conversationService */ {
        queryById: async () => ({ id: conversationId }),
        touch: async () => ({
          id: conversationId,
          kind: ConversationKind.AGENT,
          surface: ConversationSurface.CHAT,
          projectId: 'project-1',
          updatedAt: new Date(),
        }),
      } as any,
      /* promptDirectiveResolver */ { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      /* localAttachmentResolver */ { resolve: async () => [] } as any,
      /* streamCollector */ {
        forward: async function* (stream: AsyncIterable<any>) {
          let text = '';
          for await (const chunk of stream) {
            if (chunk.type === 'text-delta') text += chunk.text;
            yield chunk;
          }
          return { text, streamParts: [] };
        },
      } as any,
      /* prepareConversationContext */ {
        execute: async () => ({
          history: [],
          conversationContext: 'checkpoint handoff',
          checkpointCreated: true,
          checkpoint: {
            id: 'checkpoint-1',
            version: 1,
            summary: 'checkpoint handoff',
            createdAt: new Date('2026-08-30T12:00:00.000Z'),
            sourceReferences: ['message:old-1'],
            tokensBefore: 100,
            summaryTokens: 10,
            retainedTokens: 20,
            tokensAfter: 30,
            reason: 'conversation-context-window',
            modelMetadata: { backend: 'acp' },
          },
        }),
      } as any,
      /* memoryContext */ {
        buildContext: async (input: any) => {
          memoryContextBuildCalls++;
          expect(input).toBeDefined();
          return {
            userMemory: {
              scopeType: 'user',
              scopeId: 'local-settings-1',
              entries: [{ id: 'memory-1', title: 'Preference', content: 'remembered: user likes concise answers' }],
            },
          };
        },
      } as any,
      /* moduleRef */ createModuleRef(),
      /* capabilityResolver */ { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      /* acpWarmSession */ createAcpWarmSession(),
      /* acpUserPromptCoordinator */ createAcpUserPromptCoordinator(),
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      /* logger */ createLogger(),
    );
    (useCase as any).contextHooks = {
      capture: async () => ({ revision: 1, instructions: null, turnContext: 'remembered: user likes concise answers', context: null }),
    };
    (useCase as any).worktrees = { listProjectWorktrees: async () => ({ repositories: [], workspacePath: '/tmp/project-1' }) };

    const chunks = [];
    for await (const chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'hello' })) chunks.push(chunk);

    expect(memoryContextBuildCalls).toBe(1);
    expect(capturedAcpStreamParams.memoryContext.userMemory.entries[0].content).toContain('remembered');
    expect(capturedAcpStreamParams.conversationContext).toContain('remembered: user likes concise answers');
    expect(capturedAcpStreamParams.conversationContext).toBe('checkpoint handoff\n\n---\n\nremembered: user likes concise answers');
    expect(chunks).toContainEqual({
      type: 'context-compacted',
      checkpoint: expect.objectContaining({ id: 'checkpoint-1', backend: 'acp', continuity: 'not_retransmitted', coveredUntilMessageId: 'old-1' }),
    });
  });

  it('creates a conversation when no conversation id is provided', async () => {
    const agentId = '00000000-0000-0000-0000-000000000010';
    const newConversationId = '00000000-0000-0000-0000-000000000011';
    let conversationCreated = false;

    const conversationObject = {
      id: newConversationId,
      kind: ConversationKind.AGENT,
      surface: ConversationSurface.CHAT,
      projectId: null,
      updatedAt: new Date(),
    };

    const useCase = new GenerateConversationStreamUseCase(
      /* userPromptParser */ { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      /* aiContract */ {
        generateStream: async function* () {
          yield { type: 'text-delta', text: 'ok' } as any;
          return { text: 'ok', streamParts: [] };
        },
      } as any,
      /* acpStream */ {} as any,
      /* userSettingsService */ { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      /* messagesRepository */ {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({}),
        createAssistantConversationMessage: async () => ({}),
      } as any,
      /* agentService */ {
        queryAgentById: async () => ({
          id: agentId,
          name: 'Agent',
          type: AgentType.USER,
          resolvedExecutionSequence: [{ type: 'model', id: 'model-1', entity: { id: 'model-1', name: 'test-model' } }],
        }),
      } as any,
      /* conversationService */ {
        queryById: async () => null,
        touch: async () => conversationObject,
        create: async () => {
          conversationCreated = true;
          return conversationObject;
        },
      } as any,
      /* promptDirectiveResolver */ { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      /* localAttachmentResolver */ { resolve: async () => [] } as any,
      /* streamCollector */ {
        forward: async function* (stream: AsyncIterable<any>) {
          let text = '';
          for await (const chunk of stream) {
            if (chunk.type === 'text-delta') text += chunk.text;
            yield chunk;
          }
          return { text, streamParts: [] };
        },
      } as any,
      /* prepareConversationContext */ { execute: async () => ({ history: [], excluded: [] }) } as any,
      /* memoryContext */ { buildContext: async () => ({}) } as any,
      /* moduleRef */ createModuleRef(),
      /* capabilityResolver */ { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      /* acpWarmSession */ createAcpWarmSession(),
      /* acpUserPromptCoordinator */ createAcpUserPromptCoordinator(),
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      /* logger */ createLogger(),
    );

    for await (const _chunk of useCase.execute({ agentId: agentId as any, userPrompt: 'hello' })) {
      // Drain the stream.
    }

    expect(conversationCreated).toBe(true);
  });

  it('sends conversation history and persists user and assistant messages', async () => {
    const conversationId = '00000000-0000-0000-0000-000000000020';
    const agentId = '00000000-0000-0000-0000-000000000021';
    const messages: string[] = [];

    const useCase = new GenerateConversationStreamUseCase(
      /* userPromptParser */ { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      /* aiContract */ {
        generateStream: async function* () {
          yield { type: 'text-delta', text: 'response' } as any;
          return { text: 'response', streamParts: [] };
        },
      } as any,
      /* acpStream */ {} as any,
      /* userSettingsService */ { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      /* messagesRepository */ {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => {
          messages.push('user');
          return {};
        },
        createAssistantConversationMessage: async () => {
          messages.push('assistant');
          return {};
        },
      } as any,
      /* agentService */ {
        queryAgentById: async () => ({
          id: agentId,
          name: 'Agent',
          type: AgentType.USER,
          resolvedExecutionSequence: [{ type: 'model', id: 'model-1', entity: { id: 'model-1', name: 'test-model' } }],
        }),
      } as any,
      /* conversationService */ {
        queryById: async () => ({ id: conversationId }),
        touch: async () => ({
          id: conversationId,
          kind: ConversationKind.AGENT,
          surface: ConversationSurface.CHAT,
          projectId: null,
          updatedAt: new Date(),
        }),
      } as any,
      /* promptDirectiveResolver */ { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      /* localAttachmentResolver */ { resolve: async () => [] } as any,
      /* streamCollector */ {
        forward: async function* (stream: AsyncIterable<any>) {
          let text = '';
          for await (const chunk of stream) {
            if (chunk.type === 'text-delta') text += chunk.text;
            yield chunk;
          }
          return { text, streamParts: [] };
        },
      } as any,
      /* prepareConversationContext */ { execute: async () => ({ history: [], excluded: [] }) } as any,
      /* memoryContext */ { buildContext: async () => ({}) } as any,
      /* moduleRef */ createModuleRef(),
      /* capabilityResolver */ { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      /* acpWarmSession */ createAcpWarmSession(),
      /* acpUserPromptCoordinator */ createAcpUserPromptCoordinator(),
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      /* logger */ createLogger(),
    );

    for await (const _chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'hello' })) {
      // Drain the stream.
    }

    expect(messages).toContain('user');
    expect(messages).toContain('assistant');
  });

  it('persists partial assistant text when the stream fails after deltas', async () => {
    const conversationId = '00000000-0000-0000-0000-000000000030';
    const agentId = '00000000-0000-0000-0000-000000000031';
    let assistantText = '';

    const useCase = new GenerateConversationStreamUseCase(
      /* userPromptParser */ { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      /* aiContract */ {
        generateStream: async function* () {
          yield { type: 'text-delta', text: 'partial' } as any;
          throw new Error('Stream interrupted');
        },
      } as any,
      /* acpStream */ {} as any,
      /* userSettingsService */ { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      /* messagesRepository */ {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({}),
        createAssistantConversationMessage: async (_convId: any, params: any) => {
          assistantText = params?.text ?? '';
          return {};
        },
      } as any,
      /* agentService */ {
        queryAgentById: async () => ({
          id: agentId,
          name: 'Agent',
          type: AgentType.USER,
          resolvedExecutionSequence: [{ type: 'model', id: 'model-1', entity: { id: 'model-1', name: 'test-model' } }],
        }),
      } as any,
      /* conversationService */ {
        queryById: async () => ({ id: conversationId }),
        touch: async () => ({
          id: conversationId,
          kind: ConversationKind.AGENT,
          surface: ConversationSurface.CHAT,
          projectId: null,
          updatedAt: new Date(),
        }),
      } as any,
      /* promptDirectiveResolver */ { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      /* localAttachmentResolver */ { resolve: async () => [] } as any,
      /* streamCollector */ {
        forward: async function* (stream: AsyncIterable<any>, _onChunk?: any, onText?: (text: string) => void) {
          let text = '';
          for await (const chunk of stream) {
            if (chunk.type === 'text-delta') {
              text += chunk.text;
              if (onText) onText(chunk.text);
            }
            yield chunk;
          }
          return { text, streamParts: [] };
        },
      } as any,
      /* prepareConversationContext */ { execute: async () => ({ history: [], excluded: [] }) } as any,
      /* memoryContext */ { buildContext: async () => ({}) } as any,
      /* moduleRef */ createModuleRef(),
      /* capabilityResolver */ { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      /* acpWarmSession */ createAcpWarmSession(),
      /* acpUserPromptCoordinator */ createAcpUserPromptCoordinator(),
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      /* logger */ createLogger(),
    );

    try {
      for await (const _chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'hello' })) {
        // Drain the stream until it errors.
      }
    } catch {
      // Expected error from stream interruption.
    }

    // The use-case should still persist whatever text was generated before the failure.
    expect(assistantText).toContain('partial');
  });

  it('persists partial ACP tool calls when the stream is interrupted after tool events', async () => {
    const conversationId = '00000000-0000-0000-0000-000000000050';
    const agentId = '00000000-0000-0000-0000-000000000051';
    let persistedGeneration: any;

    const useCase = new GenerateConversationStreamUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      { generateStream: async function* () {} } as any,
      {
        generateStream: async function* () {
          yield { type: 'tool-call', toolCallId: 'tool-1', toolName: 'read_file', input: { path: '/tmp/a.txt' } } as any;
          yield { type: 'tool-result', toolCallId: 'tool-1', toolName: 'read_file', output: 'file contents' } as any;
          throw new Error('ACP process exited before session/prompt completed');
        },
      } as any,
      { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000, defaultTimeout: 120_000 }) } as any,
      {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({ id: 'user-1' }),
        createAssistantConversationMessage: async (_conversationId: string, generation: any) => {
          persistedGeneration = generation;
          return { id: 'assistant-1' };
        },
        updateMessage: async () => ({ id: 'assistant-1' }),
      } as any,
      {
        queryAgentById: async () => ({
          id: agentId,
          name: 'ACP Agent',
          type: AgentType.ACP,
          acpCommand: 'fake-acp',
          model: null,
          resolvedExecutionSequence: [{ type: 'acp', entity: { name: 'acp-primary', command: 'fake-acp', args: [], envData: null } }],
        }),
      } as any,
      {
        queryById: async () => ({ id: conversationId }),
        touch: async () => ({
          id: conversationId,
          kind: ConversationKind.AGENT,
          surface: ConversationSurface.CHAT,
          projectId: null,
          updatedAt: new Date(),
        }),
      } as any,
      { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      {
        forward: async function* (stream: AsyncIterable<any>, onChunk?: (chunk: any) => Promise<void> | void) {
          for await (const chunk of stream) {
            await onChunk?.(chunk);
            yield chunk;
          }
          return undefined;
        },
      } as any,
      { execute: async () => ({ history: [], excluded: [] }) } as any,
      { buildContext: async () => ({}) } as any,
      createModuleRef(),
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      createAcpWarmSession(),
      createAcpUserPromptCoordinator(),
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      createLogger(),
    );

    try {
      for await (const _chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'hello' })) {
        // Drain until interruption.
      }
    } catch {
      // Expected ACP interruption.
    }

    expect(persistedGeneration?.streamParts).toEqual([
      { type: 'tool-call', toolCallId: 'tool-1', toolName: 'read_file', input: { path: '/tmp/a.txt' } },
      { type: 'tool-result', toolCallId: 'tool-1', toolName: 'read_file', output: 'file contents' },
    ]);
  });

  it('falls back to streamed partial state when the provider return value is empty', async () => {
    const conversationId = '00000000-0000-0000-0000-000000000060';
    const agentId = '00000000-0000-0000-0000-000000000061';
    let persistedGeneration: any;

    const useCase = new GenerateConversationStreamUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      {
        generateStream: async function* () {
          yield { type: 'text-delta', text: 'recovered ' } as any;
          yield { type: 'text-delta', text: 'answer' } as any;
          return { text: '', streamParts: [] };
        },
      } as any,
      {} as any,
      { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({ id: 'user-1' }),
        createAssistantConversationMessage: async (_conversationId: string, generation: any) => {
          persistedGeneration = generation;
          return { id: 'assistant-1' };
        },
      } as any,
      {
        queryAgentById: async () => ({
          id: agentId,
          name: 'Agent',
          type: AgentType.USER,
          resolvedExecutionSequence: [{ type: 'model', id: 'model-1', entity: { id: 'model-1', name: 'test-model' } }],
        }),
      } as any,
      {
        queryById: async () => ({ id: conversationId }),
        touch: async () => ({
          id: conversationId,
          kind: ConversationKind.AGENT,
          surface: ConversationSurface.CHAT,
          projectId: null,
          updatedAt: new Date(),
        }),
      } as any,
      { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      {
        forward: async function* (stream: AsyncIterable<any>, onChunk?: (chunk: any) => Promise<void> | void, onText?: (text: string) => void) {
          for await (const chunk of stream) {
            await onChunk?.(chunk);
            if (chunk.type === 'text-delta' && onText) onText(chunk.text);
            yield chunk;
          }
          return undefined;
        },
      } as any,
      { execute: async () => ({ history: [], excluded: [] }) } as any,
      { buildContext: async () => ({}) } as any,
      createModuleRef(),
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      createAcpWarmSession(),
      createAcpUserPromptCoordinator(),
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      createLogger(),
    );

    for await (const _chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'hello' })) {
      // Drain the stream.
    }

    expect(persistedGeneration?.text).toBe('recovered answer');
    expect(persistedGeneration?.streamParts).toEqual([{ type: 'text-delta', text: 'recovered answer' }]);
  });

  it('persists a completed System 1 generation even when it produced no text (blocked/empty terminal)', () => {
    const resolve = (GenerateConversationStreamUseCase.prototype as any).resolvePersistedGeneration.bind({});
    // A completed run with empty text and no persistable parts (e.g. a `blocked`
    // terminal, or a `completed` that selected an empty default response) must NOT
    // collapse to `undefined` — that would surface as "All execution backends failed".
    const completedEmpty = resolve({ text: '', streamParts: [], finishReason: 'blocked', usage: undefined }, '', []);
    expect(completedEmpty).toBeDefined();
    expect(completedEmpty.text).toBe('');
    expect(completedEmpty.finishReason).toBe('blocked');

    // A completed run with terminal text persists that text.
    const completedText = resolve({ text: 'Blocked: no tool available', streamParts: [], finishReason: 'stop' }, '', []);
    expect(completedText.text).toBe('Blocked: no tool available');

    // With no completed result and nothing streamed, there is genuinely nothing to persist.
    const nothing = resolve(undefined, '', []);
    expect(nothing).toBeUndefined();
  });

  it('derives memory context from the captured Hook plan without a legacy Project flag', async () => {
    const service = new ConversationContextHookService({
      execute: async () => ({ revision: 4, instructions: null, turnContext: null, context: { sections: ['secure:project-memory'], tokens: 8 } }),
    });
    const plan = await service.capture({ projectId: 'project-1', agentId: 'agent-1', conversationId: 'conversation-1', prompt: 'hello' });
    expect(plan).toMatchObject({ revision: 4, context: { sections: ['secure:project-memory'] } });
    expect('shouldInjectMemoryContext' in GenerateConversationStreamUseCase.prototype).toBe(false);
  });
});

it('persists a failed conversation message when live capability resolution rejects the selected Engine (HAR-29/32)', async () => {
  const messages: Array<Record<string, any>> = [];
  let modelCalls = 0;
  const controller = new AbortController();
  const failure = new GenerationUnsupportedError('confidence');
  const useCase = Object.assign(Object.create(GenerateConversationStreamUseCase.prototype), {
    logger: createLogger(),
    fallbackContinuation: createFallbackContinuation(),
    moduleRef: createModuleRef(),
    agentService: {
      queryAgentById: async () => ({
        id: 'agent-1',
        model: { id: 'model-1', name: 'Model', provider: { name: 'test' } },
        resolvedExecutionSequence: [{ type: 'model', id: 'model-1', entity: { id: 'model-1', name: 'Model', provider: { name: 'test' } } }],
      }),
    },
    conversationService: {
      queryById: async () => ({ id: 'conversation-1', projectId: null }),
      touch: async () => ({ id: 'conversation-1', projectId: null, kind: ConversationKind.AGENT }),
    },
    promptDirectiveResolver: { resolve: async (prompt: string) => ({ prompt, originalPrompt: prompt, parts: [] }) },
    localAttachmentResolver: { resolve: async () => [] },
    userSettingsService: { getOrCreateDefault: async () => ({}) },
    capabilityResolver: {
      resolve: async () => {
        throw failure;
      },
    },
    userPromptParser: { parse: (text: string) => [{ type: 'text', text }] },
    memoryContext: { buildContext: async () => ({}) },
    knowledgeContext: {
      prepareContext: async () => {
        throw new Error('knowledge selection must come from a Hook');
      },
    },
    aiContract: {
      // biome-ignore lint/correctness/useYield: The Engine fixture rejects before producing a stream chunk.
      generateStream: async function* () {
        modelCalls++;
        throw failure;
      },
    },
    messagesRepository: {
      findHistoryByConversationId: async () => [],
      findContextHistoryByConversationId: async () => [],
      createUserConversationMessage: async () => {
        const message = { id: 'user', role: 'user' };
        messages.push(message);
        return message;
      },
      createAssistantConversationMessage: async (_id: string, generation: any) => {
        const message = { id: 'assistant', role: 'assistant', ...generation };
        messages.push(message);
        return message;
      },
      updateMessage: async (id: string, update: any) => Object.assign(messages.find((message) => message.id === id)!, update),
    },
  }) as GenerateConversationStreamUseCase;
  await expect(
    (async () => {
      for await (const _chunk of useCase.execute({
        conversationId: 'conversation-1' as never,
        agentId: 'agent-1' as never,
        userPrompt: 'Look up the policy',
        abortSignal: controller.signal,
      })) {
        /* drain */
      }
    })(),
  ).rejects.toBe(failure);
  expect(messages.map((message) => message.role)).toEqual(['user', 'assistant']);
  expect(messages[1]).toMatchObject({
    lifecycleStatus: 'failed',
    completedAt: null,
    text: 'GENERATION_UNSUPPORTED: confidence',
  });
  expect(messages[1]?.failedAt).toBeInstanceOf(Date);
  expect(modelCalls).toBe(0);
});

it('borrows an explicitly delegated Hook engine while retaining target identity, tools and source provenance', async () => {
  const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
  const target = { id: 'target', name: 'Titler', tools: ['rename'], systemPrompt: 'Title only', model: null };
  const source = {
    id: 'source',
    acpOptions: { modeId: 'safe', modelId: 'source-model' },
    scopeProjectId: 'project',
    model: { id: 'model' },
    executionSequence: [{ type: 'model', id: 'model' }],
    lilkaFreeRouting: null,
  };
  useCase.agentService = { queryAgentById: async (id: string) => (id === 'target' ? target : source) };
  useCase.conversationService = { queryById: async () => ({ projectId: 'project', acpOptions: { modelId: 'conversation-model' } }) };
  let effective: any;
  // biome-ignore lint/correctness/useYield: Identity fixture completes without stream chunks.
  useCase.executeForAgent = async function* (_input: any, agent: any) {
    effective = agent;
    return 'done';
  };
  const input = {
    agentId: 'target',
    userPrompt: 'Title',
    projectId: 'project',
    lifecycleTrigger: 'child',
    hookActionPath: ['source', 'target'],
    hookEngineSourceAgentId: 'source',
    parentConversationId: 'conversation',
  };
  expect(await useCase.execute(input).next()).toEqual({ done: true, value: 'done' });
  expect(effective).toMatchObject({
    id: 'target',
    tools: ['rename'],
    systemPrompt: 'Title only',
    model: source.model,
    executionSequence: source.executionSequence,
    acpOptions: { modeId: 'safe', modelId: 'conversation-model' },
  });
  await expect(useCase.execute({ ...input, lifecycleTrigger: 'conversation' }).next()).rejects.toThrow('requires a delegated Hook');
  useCase.conversationService = { queryById: async () => ({ projectId: 'other-project', acpOptions: {} }) };
  await expect(useCase.execute(input).next()).rejects.toThrow('another project');
});

it('creates the first chat identity before lifecycle capture and emits it exactly once', async () => {
  const { StableAgentLifecycle } = await import('@/server/lilka/messages/domain/services/stable-agent-lifecycle');
  const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
  const events: any[] = [];
  const persisted: any[] = [];
  useCase.agentService = { queryAgentById: async () => ({ id: 'agent', name: 'Lilkagent', scopeProjectId: 'project' }) };
  useCase.conversationService = {
    create: async (data: any) => {
      const row = { ...data, id: 'created-conversation' };
      persisted.push(row);
      return row;
    },
    queryById: async () => persisted[0],
  };
  useCase.messagesRepository = { findHistoryByConversationId: async () => [], countUserMessages: async () => 0 };
  useCase.stableLifecycle = new StableAgentLifecycle({
    emit: async (event) => {
      events.push(event);
    },
  });
  let executions = 0;
  useCase.executeForAgent = async function* (input: any) {
    executions++;
    expect(input.conversationId).toBe('created-conversation');
    yield { type: 'text-delta', delta: 'Answer' };
    return 'message';
  };
  const chunks: any[] = [];
  for await (const chunk of useCase.execute({ agentId: 'agent', projectId: 'project', userPrompt: 'New thread' })) chunks.push(chunk);
  expect(chunks.filter((chunk) => chunk.type === 'conversation-created')).toEqual([{ type: 'conversation-created', conversationId: 'created-conversation' }]);
  expect(events.map((event) => event.eventName)).toEqual(['session_start', 'agent_message_before', 'agent_message_after', 'session_end']);
  expect(events.every((event) => event.conversationId === 'created-conversation')).toBe(true);
  expect(executions).toBe(1);
  expect(persisted).toHaveLength(1);
});

it('reuses one delivered USER and its frozen hook context during recovery without rerunning lifecycle effects', async () => {
  const provenance = {
    sourceConversationId: 'parent',
    sourceConversationTitle: 'Principal',
    targetConversationId: 'child',
    targetConversationTitle: 'Revisor',
    message: 'Return exactly OK',
  };
  const user: any = {
    id: 'delivered-user',
    conversationId: 'child',
    role: 'user',
    actorUserId: 'account',
    content: [{ type: 'text', text: provenance.message }],
    providerMetadata: { conversationMessage: provenance },
  };
  const captured = { revision: 7, instructions: 'frozen instructions', turnContext: 'frozen context', context: null };
  const lifecycleCounts: number[] = [];
  let hooks = 0,
    lifecycle = 0,
    creates = 0,
    accepted = 0;
  const boundary = new Error('before inference');
  const useCase = Object.assign(Object.create(GenerateConversationStreamUseCase.prototype), {
    logger: createLogger(),
    fallbackContinuation: createFallbackContinuation(),
    moduleRef: createModuleRef(),
    agentService: { queryAgentById: async () => ({ id: 'agent', name: 'Agent' }) },
    conversationService: {
      queryById: async () => ({ id: 'child', projectId: 'project' }),
      touch: async () => ({ id: 'child', projectId: 'project', kind: ConversationKind.AGENT }),
    },
    worktrees: { listProjectWorktrees: async () => ({ repositories: [], workspacePath: '/tmp' }) },
    promptDirectiveResolver: { resolve: async (prompt: string) => ({ prompt, originalPrompt: prompt, parts: [] }) },
    localAttachmentResolver: { resolve: async () => [] },
    userSettingsService: { getOrCreateDefault: async () => ({ id: 'account' }) },
    userPromptParser: { parse: (text: string) => [{ type: 'text', text }] },
    contextHooks: {
      capture: async () => {
        hooks++;
        return captured;
      },
    },
    stableLifecycle: {
      executeStream: (_input: any, stream: any) => {
        lifecycleCounts.push(_input.userMessageCount);
        lifecycle++;
        return stream;
      },
    },
    messagesRepository: {
      findContextMessageById: async () => user,
      hasActiveContextMessage: async () => true,
      findHistoryByConversationId: async () => [user],
      countUserMessages: async (_id: string, excludedId?: string) => (excludedId === user.id ? 0 : 1),
      findContextHistoryByConversationId: async () => [user],
      createUserConversationMessage: async () => {
        creates++;
        throw new Error('must reuse incoming USER');
      },
      updateMessage: async (_id: string, update: any) => Object.assign(user, update),
    },
  }) as GenerateConversationStreamUseCase;
  const input: any = {
    agentId: 'agent',
    conversationId: 'child',
    projectId: 'project',
    userPrompt: provenance.message,
    resumeUserMessageId: user.id,
    conversationMessage: provenance,
    onUserMessagePersisted: () => {
      accepted++;
      throw boundary;
    },
  };
  const drain = async (value: any) => {
    for await (const _chunk of useCase.execute(value)) {
      /* drain to inference boundary */
    }
  };
  await expect(drain(input)).rejects.toBe(boundary);
  expect(user.providerMetadata.subagentRecoveryContext).toMatchObject({
    version: 1,
    capturedContextPlan: captured,
    sessionContext: 'frozen instructions',
    parsedPrompt: [{ type: 'text', text: provenance.message }],
  });
  await expect(drain({ ...input, deliveryRecovery: true })).rejects.toBe(boundary);
  expect({ hooks, lifecycle, creates, accepted }).toEqual({ hooks: 1, lifecycle: 2, creates: 0, accepted: 2 });
  expect(lifecycleCounts).toEqual([1, 1]);
});

it('rejects invalid or ambiguous delivery recovery before any lifecycle hook runs', async () => {
  const provenance = {
    sourceConversationId: 'parent',
    sourceConversationTitle: 'Parent',
    targetConversationId: 'child',
    targetConversationTitle: 'Child',
    message: 'same prompt',
  };
  for (const scenario of ['content', 'owner', 'scope', 'no-snapshot', 'no-id', 'missing-anchor', 'changed-account'] as const) {
    let effects = 0;
    const user: any = {
      id: 'user',
      conversationId: scenario === 'scope' ? 'other' : 'child',
      role: 'user',
      actorUserId: scenario === 'owner' ? 'other-account' : 'account',
      content: scenario === 'content' ? 'different prompt' : 'same prompt',
      providerMetadata: {
        conversationMessage: provenance,
        ...(['missing-anchor', 'changed-account'].includes(scenario) ? { subagentRecoveryContext: { version: 1, parsedPrompt: [] } } : {}),
      },
    };
    const useCase = Object.assign(Object.create(GenerateConversationStreamUseCase.prototype), {
      agentService: { queryAgentById: async () => ({ id: 'agent' }) },
      messagesRepository: {
        findContextMessageById: async () => user,
        hasActiveContextMessage: async () => false,
        findContextHistoryByConversationId: async () => [],
      },
      userSettingsService: { getOrCreateDefault: async () => ({ id: 'account' }) },
      stableLifecycle: {
        executeStream: () => {
          effects++;
          throw new Error('must not execute hooks');
        },
      },
    }) as GenerateConversationStreamUseCase;
    await expect(
      useCase
        .execute({
          agentId: 'agent',
          conversationId: 'child',
          userPrompt: 'same prompt',
          conversationMessage: provenance,
          resumeUserMessageId: scenario === 'no-id' ? undefined : 'user',
          accountUserId: scenario === 'changed-account' ? 'previous-account' : undefined,
          deliveryRecovery: true,
        } as any)
        .next(),
    ).rejects.toThrow(
      scenario === 'no-id'
        ? 'SUBAGENT_RESUME_MESSAGE_REQUIRED'
        : scenario === 'changed-account'
          ? 'SUBAGENT_PRINCIPAL_CHANGED'
          : scenario === 'missing-anchor'
            ? 'SUBAGENT_RESUME_CONTEXT_ANCHOR_MISSING'
            : scenario === 'no-snapshot'
              ? 'SUBAGENT_RETRY_CONTEXT_REQUIRES_RECONCILIATION'
              : 'SUBAGENT_RESUME_MESSAGE_MISMATCH',
    );
    expect(effects).toBe(0);
  }
});

describe('GenerateConversationStreamUseCase goal command', () => {
  it('replaces the model prompt with the goal kickoff while persisting the original /goal command', async () => {
    const conversationId = '00000000-0000-0000-0000-0000000000a1';
    const agentId = '00000000-0000-0000-0000-0000000000a2';
    const model = { id: 'model-1', name: 'goal-model', contextWindow: 8192, provider: { name: 'goal-provider' } };
    const conversation = {
      id: conversationId,
      kind: ConversationKind.AGENT,
      surface: ConversationSurface.CHAT,
      projectId: '00000000-0000-0000-0000-0000000000a3',
      targetId: agentId,
      workspaceSelection: null,
      updatedAt: new Date(),
    };
    let modelPrompt = '';
    let persistedUserPrompt: any;
    const goalCommand = {
      resolve: async (input: any) => {
        expect(input.prompt).toBe('/goal ship the checkout fix');
        expect(input.conversationId).toBe(conversationId);
        expect(input.projectId).toBe(conversation.projectId);
        expect(input.hasExplicitCommand).toBe(false);
        return { prompt: 'GOAL KICKOFF PROMPT', displayPrompt: '/goal ship the checkout fix' };
      },
    };

    const useCase = new GenerateConversationStreamUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      {
        generateStream: async function* (input: any) {
          modelPrompt = input.parsedPrompt?.find((part: any) => part.type === 'text')?.text ?? input.userPrompt;
          yield { type: 'text-delta', text: 'working' } as any;
          return { text: 'working', streamParts: [] };
        },
      } as any,
      { generateStream: async function* () {} } as any,
      { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async (_conversationId: string, parsedPrompt: any) => {
          persistedUserPrompt = parsedPrompt;
          return { id: 'message-1' };
        },
        updateMessage: async (_id: string, update: any) => ({ id: 'message-1', ...update }),
        createAssistantConversationMessage: async () => ({}),
      } as any,
      {
        queryAgentById: async () => ({
          id: agentId,
          name: 'Goal agent',
          type: AgentType.INTERNAL,
          contextStrategy: 'compact',
          systemPrompt: 'system',
          model,
          resolvedExecutionSequence: [{ type: 'model', entity: model }],
        }),
      } as any,
      {
        queryById: async () => conversation,
        touch: async () => conversation,
      } as any,
      { resolve: async (prompt: string) => ({ originalPrompt: prompt, prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      {
        forward: async function* (stream: AsyncIterable<any>) {
          let text = '';
          for await (const chunk of stream) {
            if (chunk.type === 'text-delta') text += chunk.text;
            yield chunk;
          }
          return { text, streamParts: [] };
        },
      } as any,
      { execute: async () => ({ history: [], conversationContext: null, excluded: [] }) } as any,
      { buildContext: async () => ({ userMemory: { scopeType: 'user', scopeId: 'user-1', entries: [] } }) } as any,
      createModuleRef(),
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      createAcpWarmSession(),
      createAcpUserPromptCoordinator(),
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      createLogger(),
      { listProjectWorktrees: async () => ({ repositories: [], workspacePath: '/tmp/goal-workspace' }) } as any,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      goalCommand as any,
    );

    for await (const _chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: '/goal ship the checkout fix' })) {
      /* drain */
    }

    expect(modelPrompt).toBe('GOAL KICKOFF PROMPT');
    expect(persistedUserPrompt).toEqual([{ type: 'text', text: '/goal ship the checkout fix' }]);
  });

  it('streams oversized acp-commands live without writing them to JournalPartBuffer or persisting them in assistant streamParts', async () => {
    const conversationId = '019b96d2-8488-7c5f-9a91-7e39bb11d999';
    const agentId = '019b96d2-8488-7c5f-9a91-7e39bb11d998';
    const acpProvider = { id: 'acp-provider-1', name: 'ACP CLI', command: 'claude' };
    const conversation = { id: conversationId, projectId: null, kind: ConversationKind.AGENT };
    const commands = Array.from({ length: 350 }, (_, index) => ({
      name: `acp-cmd-${index}`,
      description: `Large ACP command description ${'z'.repeat(180)} #${index}`,
      inputHint: '<arg>',
    }));
    // > 64 KiB so appending it to JournalPartBuffer would throw StreamCapacityError.
    expect(Buffer.byteLength(JSON.stringify(commands))).toBeGreaterThan(70 * 1024);

    const journalBatches: Array<{ parts: Array<{ type: string }> }> = [];
    let persistedGeneration: any = null;

    const executionTraces = {
      ensureConversationTrace: async () => ({ id: 'trace-acp-1' }),
      appendExecutionEvent: async () => undefined,
      closeExecution: async () => undefined,
      captureConversationContext: async () => undefined,
    };
    const executionJournal = {
      startModelCall: async () => ({ id: 'model-call-acp-1' }),
      markModelCallSent: async () => undefined,
      getModelCall: async () => ({ id: 'model-call-acp-1' }),
      appendPartBatch: async (batch: { parts: Array<{ type: string }> }) => {
        journalBatches.push(batch);
        return null;
      },
      correlateMessage: async () => undefined,
      closeModelCall: async () => undefined,
    };

    const useCase = new GenerateConversationStreamUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      { generateStream: async function* () {} } as any,
      {
        generateStream: async function* () {
          yield { type: 'acp-commands', commands } as any;
          yield { type: 'text-delta', text: 'clean reply' } as any;
          yield { type: 'finish', finishReason: 'stop' } as any;
          return { text: 'clean reply', streamParts: [{ type: 'text-delta', text: 'clean reply' }], finishReason: 'stop' };
        },
      } as any,
      { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({ id: 'user-msg-1' }),
        updateMessage: async (_id: string, update: any) => ({ id: 'user-msg-1', ...update }),
        createAssistantConversationMessage: async (_cid: string, generation: any) => {
          persistedGeneration = generation;
          return { id: 'assistant-msg-1', lifecycleStatus: 'completed' };
        },
      } as any,
      {
        queryAgentById: async () => ({
          id: agentId,
          name: 'ACP agent',
          type: AgentType.ACP,
          contextStrategy: 'compact',
          systemPrompt: 'system',
          acpProvider,
          resolvedExecutionSequence: [{ type: 'acp', id: acpProvider.id, entity: acpProvider }],
        }),
      } as any,
      {
        queryById: async () => conversation,
        touch: async () => conversation,
      } as any,
      { resolve: async (prompt: string) => ({ originalPrompt: prompt, prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      {
        forward: async function* (stream: AsyncIterable<any>, onChunk?: (chunk: any) => Promise<any>, onText?: (text: string) => void) {
          let text = '';
          for await (const chunk of stream) {
            const forwarded = (await onChunk?.(chunk)) ?? chunk;
            if (forwarded.type === 'text-delta') {
              text += forwarded.text;
              onText?.(forwarded.text);
            }
            yield forwarded;
          }
          return { text, streamParts: [{ type: 'text-delta', text }], finishReason: 'stop' };
        },
      } as any,
      { execute: async () => ({ history: [], conversationContext: null, excluded: [] }) } as any,
      { buildContext: async () => ({}) } as any,
      createModuleRef(),
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      createAcpWarmSession(),
      createAcpUserPromptCoordinator(),
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      createLogger(),
      undefined,
      executionTraces as any,
      executionJournal as any,
    );

    const emitted: Array<{ type: string; commands?: unknown[] }> = [];
    for await (const chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'hi' })) {
      emitted.push(chunk as any);
    }

    const acpCommandsEvent = emitted.find((chunk) => chunk.type === 'acp-commands');
    expect(acpCommandsEvent?.commands).toHaveLength(350);
    const journaledPartTypes = journalBatches.flatMap((batch) => batch.parts.map((part) => part.type));
    expect(journaledPartTypes).toEqual(['text-delta']);
    expect(journaledPartTypes).not.toContain('acp-commands');
    expect(journaledPartTypes).not.toContain('finish');
    expect(persistedGeneration?.streamParts).toEqual([{ type: 'text-delta', text: 'clean reply' }]);
  });

  it('borrows a warm ACP session on global/Home conversations when projectId is null', async () => {
    const conversationId = '00000000-0000-0000-0000-000000000090';
    const agentId = '00000000-0000-0000-0000-000000000091';
    const warmSessionId = '00000000-0000-0000-0000-000000000092';
    const borrowedConnection = { sessionId: 'home-warm-conn' };
    const acquireCalls: Array<unknown[]> = [];
    const releasedIds: string[] = [];
    let streamConnection: unknown;

    const useCase = new GenerateConversationStreamUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      { generateStream: async function* () {} } as any,
      {
        generateStream: async function* (params: any) {
          streamConnection = params.connection;
          yield { type: 'text-delta', text: 'ok' } as any;
          return { text: 'ok', finishReason: 'stop' };
        },
      } as any,
      { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000, defaultTimeout: 120_000 }) } as any,
      {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({ id: '00000000-0000-0000-0000-000000000093', createdAt: new Date() }),
        createAssistantConversationMessage: async () => ({}),
      } as any,
      {
        queryAgentById: async () => ({
          id: agentId,
          name: 'Lil K-agent',
          type: AgentType.ACP,
          scopeType: 'global',
          scopeProjectId: null,
          resolvedExecutionSequence: [{ type: 'acp', id: 'acp-home', entity: { id: 'acp-home', name: 'Claude ACP', command: 'claude-acp' } }],
        }),
      } as any,
      {
        queryById: async () => ({ id: conversationId, projectId: null }),
        touch: async () => ({
          id: conversationId,
          kind: ConversationKind.AGENT,
          surface: ConversationSurface.CHAT,
          projectId: null,
          updatedAt: new Date(),
        }),
      } as any,
      { resolve: async (prompt: string) => ({ originalPrompt: prompt, prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      {
        forward: async function* (stream: AsyncIterable<any>) {
          let text = '';
          for await (const chunk of stream) {
            if (chunk.type === 'text-delta') text += chunk.text;
            yield chunk;
          }
          return { text, streamParts: [], finishReason: 'stop' };
        },
      } as any,
      { execute: async () => ({ history: [], conversationContext: null, excluded: [] }) } as any,
      { buildContext: async () => ({}) } as any,
      createModuleRef(),
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      {
        acquire: async (...args: unknown[]) => {
          acquireCalls.push(args);
          return borrowedConnection;
        },
        releaseAcquire: (id: string) => {
          releasedIds.push(id);
        },
        invalidate: () => {},
      } as any,
      createAcpUserPromptCoordinator(),
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      createLogger(),
    );

    for await (const _chunk of useCase.execute({
      conversationId: conversationId as any,
      agentId: agentId as any,
      warmSessionId: warmSessionId as any,
      userPrompt: 'hello home',
    })) {
      // Drain stream.
    }

    expect(acquireCalls).toEqual([
      [
        warmSessionId,
        {
          projectId: null,
          conversationId,
          agentId,
          workspaceCwd: undefined,
        },
      ],
    ]);
    expect(streamConnection).toBe(borrowedConnection);
    expect(releasedIds).toEqual([warmSessionId]);
  });

  it('runs cleanly with explicit modelOverride even when the agent has an empty executionSequence', async () => {
    const conversationId = '019b96d2-8488-7c5f-9a91-7e39bb11d701';
    const agentId = '019b96d2-8488-7c5f-9a91-7e39bb11d702';
    const overrideModel = {
      id: '019b96d2-8488-7c5f-9a91-7e39bb11d703',
      name: 'claude-sonnet-4-6',
      provider: { id: 'prov-1', name: 'anthropic' },
    } as any;
    const conversation = { id: conversationId, projectId: null, kind: ConversationKind.AGENT };

    let streamModel: any = null;
    let contextModel: any = null;
    let attachmentModel: any = null;

    const useCase = new GenerateConversationStreamUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      {
        generateStream: async function* (input: any) {
          streamModel = input.model;
          yield { type: 'text-delta', text: 'overridden reply' } as any;
          return { text: 'overridden reply', streamParts: [], finishReason: 'stop' };
        },
      } as any,
      { generateStream: async function* () {} } as any,
      { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({ id: 'message-user-1' }),
        updateMessage: async (_id: string, update: any) => ({ id: 'message-user-1', ...update }),
        createAssistantConversationMessage: async () => ({ id: 'message-assistant-1' }),
      } as any,
      {
        queryAgentById: async () => ({
          id: agentId,
          name: 'Headless Agent',
          type: AgentType.INTERNAL,
          contextStrategy: 'compact',
          systemPrompt: 'system',
          model: null,
          executionSequence: [],
          resolvedExecutionSequence: [],
        }),
      } as any,
      {
        queryById: async () => conversation,
        touch: async () => conversation,
      } as any,
      { resolve: async (prompt: string) => ({ originalPrompt: prompt, prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      {
        resolve: async (_attachments: unknown[], model: unknown) => {
          attachmentModel = model;
          return [];
        },
      } as any,
      {
        forward: async function* (stream: AsyncIterable<any>) {
          let text = '';
          for await (const chunk of stream) {
            if (chunk.type === 'text-delta') text += chunk.text;
            yield chunk;
          }
          return { text, streamParts: [], finishReason: 'stop' };
        },
      } as any,
      {
        execute: async (input: any) => {
          contextModel = input.model;
          return { history: [], conversationContext: null, excluded: [] };
        },
      } as any,
      { buildContext: async () => ({ userMemory: { scopeType: 'user', scopeId: 'user-1', entries: [] } }) } as any,
      createModuleRef(),
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      createAcpWarmSession(),
      createAcpUserPromptCoordinator(),
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      createLogger(),
    );

    const chunks: any[] = [];
    for await (const chunk of useCase.execute({
      conversationId: conversationId as any,
      agentId: agentId as any,
      userPrompt: 'hello headless',
      modelOverride: overrideModel,
    })) {
      chunks.push(chunk);
    }

    expect(streamModel).toBe(overrideModel);
    expect(contextModel).toMatchObject({ id: overrideModel.id, name: overrideModel.name });
    expect(attachmentModel).toBe(overrideModel);
    expect(chunks.some((c) => c.type === 'text-delta' && c.text === 'overridden reply')).toBe(true);
  });

  it('retries the same model on transient mid-stream ECONNRESET with continuation handoff when no fallback entry exists', async () => {
    const conversationId = '019b96d2-8488-7c5f-9a91-7e39bb11d801';
    const agentId = '019b96d2-8488-7c5f-9a91-7e39bb11d802';
    const singleModel = {
      id: '019b96d2-8488-7c5f-9a91-7e39bb11d803',
      name: 'gemini-3-flash-preview',
      contextWindow: 128_000,
      provider: { id: 'prov-1', name: 'google' },
    } as any;
    const conversation = { id: conversationId, projectId: null, kind: ConversationKind.AGENT };

    let attempts = 0;
    const observedPreferNonStreaming: Array<boolean | undefined> = [];
    let secondAttemptContext = '';
    const traceEvents: Array<{ type: string; payload?: Record<string, unknown> }> = [];
    const startedModelCallKeys: string[] = [];
    const recordedStepUsages: Array<{ callId: string; usage: Record<string, unknown> }> = [];
    let persistedGeneration: any = null;

    const executionTraces = {
      ensureConversationTrace: async () => ({ id: 'trace-retry-1' }),
      appendExecutionEvent: async (_traceId: string, event: { type: string; payload?: Record<string, unknown> }) => {
        traceEvents.push(event);
      },
      closeExecution: async () => undefined,
      captureConversationContext: async () => undefined,
    };
    const executionJournal = {
      startModelCall: async (input: { idempotencyKey: string; backendAttempt: number }) => {
        startedModelCallKeys.push(input.idempotencyKey);
        return { id: `call-${input.backendAttempt}` };
      },
      markModelCallSent: async () => undefined,
      getModelCall: async (id: string) => ({ id }),
      appendPartBatch: async () => null,
      recordStepUsage: async (callId: string, usage: Record<string, unknown>) => {
        recordedStepUsages.push({ callId, usage });
      },
      correlateMessage: async () => undefined,
      closeModelCall: async () => undefined,
    };

    const useCase = new GenerateConversationStreamUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      {
        generateStream: async function* (input: any) {
          attempts += 1;
          observedPreferNonStreaming.push(input.preferNonStreaming);
          if (attempts === 1) {
            yield { type: 'text-delta', text: 'partial-before-drop ' } as any;
            yield { type: 'tool-call', toolCallId: 'tc-1', toolName: 'file_read', input: { path: 'src/a.ts' } } as any;
            yield { type: 'finish-step', usage: { inputTokens: 1_100, outputTokens: 90, totalTokens: 1_190 } } as any;
            throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
          }
          secondAttemptContext = input.conversationContext ?? '';
          yield { type: 'text-delta', text: 'recovered-after-retry' } as any;
          yield { type: 'finish-step', usage: { inputTokens: 1_400, outputTokens: 60, totalTokens: 1_460 } } as any;
          return {
            text: 'recovered-after-retry',
            streamParts: [{ type: 'text-delta', text: 'recovered-after-retry' }],
            finishReason: 'stop',
            usage: { inputTokens: 1_400, outputTokens: 60, totalTokens: 1_460 },
          };
        },
      } as any,
      { generateStream: async function* () {} } as any,
      { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({ id: 'user-msg-retry' }),
        updateMessage: async (_id: string, update: any) => ({ id: 'user-msg-retry', ...update }),
        createAssistantConversationMessage: async (_cid: string, generation: any) => {
          persistedGeneration = generation;
          return { id: 'assistant-msg-retry', lifecycleStatus: 'completed' };
        },
      } as any,
      {
        queryAgentById: async () => ({
          id: agentId,
          name: 'Single Model Agent',
          type: AgentType.INTERNAL,
          contextStrategy: 'compact',
          systemPrompt: 'system',
          model: singleModel,
          resolvedExecutionSequence: [{ type: 'model', id: singleModel.id, entity: singleModel }],
        }),
      } as any,
      {
        queryById: async () => conversation,
        touch: async () => conversation,
      } as any,
      { resolve: async (prompt: string) => ({ originalPrompt: prompt, prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      {
        forward: async function* (stream: AsyncIterable<any>, onChunk?: (chunk: any) => Promise<any>, onText?: (text: string) => void) {
          let text = '';
          for await (const chunk of stream) {
            const forwarded = (await onChunk?.(chunk)) ?? chunk;
            if (forwarded.type === 'text-delta') {
              text += forwarded.text;
              onText?.(forwarded.text);
            }
            yield forwarded;
          }
          return { text, streamParts: [{ type: 'text-delta', text }], finishReason: 'stop' };
        },
      } as any,
      { execute: async () => ({ history: [], conversationContext: null, excluded: [] }) } as any,
      { buildContext: async () => ({}) } as any,
      createModuleRef(),
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      createAcpWarmSession(),
      createAcpUserPromptCoordinator(),
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      createLogger(),
      undefined,
      executionTraces as any,
      executionJournal as any,
    );

    const chunks: any[] = [];
    for await (const chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'run' })) {
      chunks.push(chunk);
    }

    expect(attempts).toBe(2);
    expect(observedPreferNonStreaming).toEqual([false, true]);
    expect(startedModelCallKeys).toHaveLength(2);
    expect(startedModelCallKeys[0]).not.toBe(startedModelCallKeys[1]);
    expect(secondAttemptContext).toContain('partial-before-drop');
    expect(secondAttemptContext).toContain('Execution parts:');
    expect(recordedStepUsages).toEqual([
      { callId: 'call-1', usage: { inputTokens: 1_100, outputTokens: 90, totalTokens: 1_190, firstStepInputTokens: 1_100 } },
      { callId: 'call-2', usage: { inputTokens: 1_400, outputTokens: 60, totalTokens: 1_460, firstStepInputTokens: 1_400 } },
    ]);
    expect(traceEvents.some((event) => event.type === 'model.continuation_handoff' && event.payload?.sameModelRetry === 1)).toBe(true);
    expect(persistedGeneration?.text).toBe('partial-before-drop recovered-after-retry');
  });

  it('persists incremental finish-step usage and cleanly closes modelCall as cancelled when aborted without throwing from buffer.flush()', async () => {
    const conversationId = '019b96d2-8488-7c5f-9a91-7e39bb11d811';
    const agentId = '019b96d2-8488-7c5f-9a91-7e39bb11d812';
    const singleModel = {
      id: '019b96d2-8488-7c5f-9a91-7e39bb11d813',
      name: 'gemini-3-flash-preview',
      contextWindow: 128_000,
      provider: { id: 'prov-1', name: 'google' },
    } as any;
    const conversation = { id: conversationId, projectId: null, kind: ConversationKind.AGENT };

    const abortController = new AbortController();
    const recordedStepUsages: Array<{ callId: string; usage: Record<string, unknown> }> = [];
    const closedCalls: Array<{ id: string; status: string; payload?: Record<string, unknown> }> = [];

    const executionTraces = {
      ensureConversationTrace: async () => ({ id: 'trace-abort-1' }),
      appendExecutionEvent: async () => undefined,
      closeExecution: async () => undefined,
      captureConversationContext: async () => undefined,
    };
    const executionJournal = {
      startModelCall: async () => ({ id: 'call-abort-1' }),
      markModelCallSent: async () => undefined,
      getModelCall: async () => ({ id: 'call-abort-1' }),
      appendPartBatch: async () => null,
      recordStepUsage: async (callId: string, usage: Record<string, unknown>) => {
        recordedStepUsages.push({ callId, usage });
      },
      visitCommittedConversationParts: async () => undefined,
      correlateMessage: async () => undefined,
      closeModelCall: async (id: string, status: string, payload?: Record<string, unknown>) => {
        closedCalls.push({ id, status, payload });
      },
    };

    const useCase = new GenerateConversationStreamUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      {
        generateStream: async function* () {
          yield { type: 'text-delta', text: 'step-1-work' } as any;
          yield { type: 'finish-step', usage: { inputTokens: 2_000, outputTokens: 150, totalTokens: 2_150 } } as any;
          abortController.abort(new DOMException('Timeout', 'AbortError'));
          throw new DOMException('Timeout', 'AbortError');
        },
      } as any,
      { generateStream: async function* () {} } as any,
      { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({ id: 'user-msg-abort' }),
        updateMessage: async (_id: string, update: any) => ({ id: 'user-msg-abort', ...update }),
        createAssistantConversationMessage: async () => ({ id: 'assistant-msg-abort', lifecycleStatus: 'cancelled' }),
      } as any,
      {
        queryAgentById: async () => ({
          id: agentId,
          name: 'Abort Agent',
          type: AgentType.INTERNAL,
          contextStrategy: 'compact',
          systemPrompt: 'system',
          model: singleModel,
          resolvedExecutionSequence: [{ type: 'model', id: singleModel.id, entity: singleModel }],
        }),
      } as any,
      {
        queryById: async () => conversation,
        touch: async () => conversation,
      } as any,
      { resolve: async (prompt: string) => ({ originalPrompt: prompt, prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      {
        forward: async function* (stream: AsyncIterable<any>, onChunk?: (chunk: any) => Promise<any>, onText?: (text: string) => void) {
          let text = '';
          for await (const chunk of stream) {
            const forwarded = (await onChunk?.(chunk)) ?? chunk;
            if (forwarded.type === 'text-delta') {
              text += forwarded.text;
              onText?.(forwarded.text);
            }
            yield forwarded;
          }
          return { text, streamParts: [], finishReason: 'stop' };
        },
      } as any,
      { execute: async () => ({ history: [], conversationContext: null, excluded: [] }) } as any,
      { buildContext: async () => ({}) } as any,
      createModuleRef(),
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      createAcpWarmSession(),
      createAcpUserPromptCoordinator(),
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      createLogger(),
      undefined,
      executionTraces as any,
      executionJournal as any,
    );

    await expect(
      (async () => {
        for await (const _chunk of useCase.execute({
          conversationId: conversationId as any,
          agentId: agentId as any,
          userPrompt: 'long task',
          abortSignal: abortController.signal,
        })) {
          /* drain */
        }
      })(),
    ).rejects.toThrow('Timeout');

    expect(recordedStepUsages).toEqual([
      { callId: 'call-abort-1', usage: { inputTokens: 2_000, outputTokens: 150, totalTokens: 2_150, firstStepInputTokens: 2_000 } },
    ]);
    expect(closedCalls[0]?.status).toBe('cancelled');
    expect(closedCalls[0]?.payload?.usage).toMatchObject({
      inputTokens: 2_000,
      outputTokens: 150,
      firstStepInputTokens: 2_000,
    });
  });
});

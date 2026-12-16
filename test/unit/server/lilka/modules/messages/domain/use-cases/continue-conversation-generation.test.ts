import { describe, expect, it } from 'bun:test';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ModelMessage } from 'ai';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import {
  buildInterruptedTurnContinuationContext,
  GenerateConversationStreamUseCase,
  hasMeaningfulAssistantOutput,
} from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { mergeAdjacentAssistantMessages } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import type { UUID } from '@/server/shared/types/uuid';

const CONVERSATION_ID = '019b96d2-8488-7c5f-9a91-7e39bb11d951' as UUID;
const AGENT_ID = '019b96d2-8488-7c5f-9a91-7e39bb11d952' as UUID;
const USER_MSG_ID = '019b96d2-8488-7c5f-9a91-7e39bb11d953' as UUID;
const ASSISTANT_MSG_ID = '019b96d2-8488-7c5f-9a91-7e39bb11d954' as UUID;

function createLogger() {
  return { setContext: () => {}, info: () => {}, warn: () => {}, error: () => {}, debug: () => {}, trace: () => {} } as any;
}

function createUseCaseHarness(activeHistory: any[], options?: { backend?: 'model' | 'acp' }) {
  const createdUserMessages: any[] = [];
  const createdAssistantMessages: any[] = [];
  const supersededCalls: Array<{ ids: UUID[]; reason: string; supersessionReason: string }> = [];
  let capturedAiParams: any;
  let capturedAcpParams: any;
  let capturedPrepareContextParams: any;

  const modelEntity = { id: 'model-1', name: 'gpt-4o', contextWindow: 128_000, provider: { name: 'openai' } };
  const acpEntity = { id: 'acp-1', name: 'claude-acp', command: 'claude' };

  const agent = {
    id: AGENT_ID,
    name: 'Dev Agent',
    systemPrompt: 'You are helpful.',
    contextStrategy: AgentContextStrategy.SLIDING_WINDOW,
    model: options?.backend === 'acp' ? null : modelEntity,
    acpProvider: options?.backend === 'acp' ? acpEntity : null,
    resolvedExecutionSequence:
      options?.backend === 'acp' ? [{ type: 'acp', id: acpEntity.id, entity: acpEntity }] : [{ type: 'model', id: modelEntity.id, entity: modelEntity }],
    toolCallPermissions: [],
  };

  const useCase = new GenerateConversationStreamUseCase(
    { parse: (text: string) => [{ type: 'text', text }] } as any,
    {
      async *generateStream(params: any) {
        capturedAiParams = params;
        yield { type: 'text-delta', text: 'continued part' };
        return { text: 'continued part', streamParts: [{ type: 'text-delta', text: 'continued part' }], finishReason: 'stop' };
      },
    } as any,
    {
      async *generateStream(params: any) {
        capturedAcpParams = params;
        yield { type: 'text-delta', text: 'acp continued' };
        return { text: 'acp continued', streamParts: [{ type: 'text-delta', text: 'acp continued' }], finishReason: 'stop' };
      },
    } as any,
    { getOrCreateDefault: async () => ({ id: 'local-user', activeAccountId: null, defaultTimeout: 120_000, contextWindowCapTokens: null }) } as any,
    {
      findContextHistoryByConversationId: async () => activeHistory,
      countUserMessages: async () => activeHistory.filter((m) => m.role === MessageRole.USER).length,
      createUserConversationMessage: async (...args: any[]) => {
        createdUserMessages.push(args);
        return { id: 'unexpected-user-id', role: MessageRole.USER, content: args[1], createdAt: new Date() };
      },
      createAssistantConversationMessage: async (_convId: any, generation: any, _actor: any, runId: any) => {
        const saved = { id: 'new-assistant-id', role: MessageRole.ASSISTANT, generationRunId: runId, ...generation, lifecycleStatus: 'completed' };
        createdAssistantMessages.push(saved);
        return saved;
      },
      updateMessage: async (_id: any, patch: any) => patch,
      supersedeConversationMessages: async (ids: UUID[], reason: string, supersessionReason: string) => {
        supersededCalls.push({ ids, reason, supersessionReason });
        return ids.length;
      },
      markMessagesExcludedFromContext: async () => undefined,
    } as any,
    { queryAgentById: async () => agent } as any,
    {
      queryById: async () => ({ id: CONVERSATION_ID, kind: ConversationKind.AGENT, projectId: null, targetId: AGENT_ID }),
      touch: async () => ({ id: CONVERSATION_ID, kind: ConversationKind.AGENT, projectId: null, targetId: AGENT_ID }),
    } as any,
    { resolve: async () => ({ originalPrompt: '', prompt: '', parts: [], explicitSkills: [], fileMentions: [] }) } as any,
    { resolve: async () => [] } as any,
    {
      async *forward(stream: AsyncGenerator<any, any, any>, onChunk: any, onText: any) {
        let next = await stream.next();
        while (!next.done) {
          const chunk = next.value;
          if (chunk.type === 'text-delta' && typeof chunk.text === 'string') onText(chunk.text);
          yield await onChunk(chunk);
          next = await stream.next();
        }
        return next.value;
      },
    } as any,
    {
      execute: async (params: any) => {
        capturedPrepareContextParams = params;
        return { history: params.history };
      },
    } as any,
    { buildContext: async () => ({ userMemory: '', projectMemory: '', blocks: [] }) } as any,
    { get: () => null } as any,
    { resolve: async () => ({ skills: [] }) } as any,
    { acquireProvider: async () => null, releaseAcquire: () => {}, invalidate: () => {} } as any,
    { hasPending: () => false, cancelPending: () => undefined } as any,
    new StreamIdlePauseTracker(),
    new FallbackContinuationService(),
    createLogger(),
  );

  return {
    useCase,
    createdUserMessages,
    createdAssistantMessages,
    supersededCalls,
    getCapturedAiParams: () => capturedAiParams,
    getCapturedAcpParams: () => capturedAcpParams,
    getCapturedPrepareContextParams: () => capturedPrepareContextParams,
  };
}

describe('continueConversationGeneration backend flow', () => {
  it('classifies meaningful vs empty interrupted assistant messages accurately', () => {
    expect(hasMeaningfulAssistantOutput({ content: '', output: '', streamParts: [], lifecycleStatus: 'cancelled' })).toBe(false);
    expect(
      hasMeaningfulAssistantOutput({
        content: 'Provider timeout',
        output: 'Provider timeout',
        streamParts: [{ type: 'error', error: 'Provider timeout' }],
        lifecycleStatus: 'failed',
      }),
    ).toBe(false);
    expect(
      hasMeaningfulAssistantOutput({
        content: 'Partial answer so far',
        output: 'Partial answer so far',
        streamParts: [{ type: 'text-delta', text: 'Partial answer so far' }],
        lifecycleStatus: 'cancelled',
      }),
    ).toBe(true);
    expect(
      hasMeaningfulAssistantOutput({
        content: '',
        output: '',
        streamParts: [{ type: 'tool-call', toolCallId: 'tc-1', toolName: 'read_file', input: {} }],
        lifecycleStatus: 'failed',
      }),
    ).toBe(true);
  });

  it('continues a cancelled partial assistant message without creating a new USER message', async () => {
    const history = [
      { id: USER_MSG_ID, role: MessageRole.USER, content: [{ type: 'text', text: 'Implement feature X' }], lifecycleStatus: 'completed' },
      {
        id: ASSISTANT_MSG_ID,
        role: MessageRole.ASSISTANT,
        generationRunId: 'prev-run-1',
        content: 'Step 1 done.',
        output: 'Step 1 done.',
        streamParts: [{ type: 'text-delta', text: 'Step 1 done.' }],
        lifecycleStatus: 'cancelled',
      },
    ];
    const harness = createUseCaseHarness(history);
    const chunks: any[] = [];
    for await (const chunk of harness.useCase.execute({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: '',
      continueGeneration: true,
    })) {
      chunks.push(chunk);
    }

    expect(harness.createdUserMessages).toHaveLength(0);
    expect(harness.supersededCalls).toHaveLength(0);
    expect(harness.getCapturedPrepareContextParams().currentMessageId).toBeUndefined();
    expect(harness.getCapturedAiParams().history).toHaveLength(2);
    expect(harness.getCapturedAiParams().parsedPrompt[0].text).toContain('paused your previous response');
    expect(harness.createdAssistantMessages).toHaveLength(1);
    expect(harness.createdAssistantMessages[0].providerMetadata.continuationOf).toEqual({
      mode: 'continue_partial',
      messageId: ASSISTANT_MSG_ID,
      runId: 'prev-run-1',
      reason: 'cancelled',
    });
  });

  it('supersedes an empty failed assistant message and retries the original USER prompt without duplicating it', async () => {
    const history = [
      { id: USER_MSG_ID, role: MessageRole.USER, content: [{ type: 'text', text: 'Explain event loops' }], lifecycleStatus: 'completed' },
      {
        id: ASSISTANT_MSG_ID,
        role: MessageRole.ASSISTANT,
        generationRunId: 'prev-run-2',
        content: '429 rate limited',
        output: '429 rate limited',
        streamParts: [{ type: 'error', error: '429 rate limited' }],
        lifecycleStatus: 'failed',
      },
    ];
    const harness = createUseCaseHarness(history);
    for await (const _chunk of harness.useCase.execute({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: '',
      continueGeneration: true,
    })) {
      // consume
    }

    expect(harness.createdUserMessages).toHaveLength(0);
    expect(harness.supersededCalls).toEqual([
      {
        ids: [ASSISTANT_MSG_ID],
        reason: 'superseded_by_continuation',
        supersessionReason: 'continuation_from_empty',
      },
    ]);
    expect(harness.getCapturedPrepareContextParams().currentMessageId).toBe(USER_MSG_ID);
    expect(harness.getCapturedAiParams().history).toHaveLength(0);
    expect(harness.getCapturedAiParams().parsedPrompt).toEqual([{ type: 'text', text: 'Explain event loops' }]);
    expect(harness.createdAssistantMessages[0].providerMetadata.continuationOf).toEqual({
      mode: 'retry_empty',
      messageId: ASSISTANT_MSG_ID,
      runId: 'prev-run-2',
      reason: 'failed',
    });
  });

  it('includes interrupted tool handoff context when continuing an ACP turn with partial tool activity', async () => {
    const history = [
      { id: USER_MSG_ID, role: MessageRole.USER, content: [{ type: 'text', text: 'Run checks' }], lifecycleStatus: 'completed' },
      {
        id: ASSISTANT_MSG_ID,
        role: MessageRole.ASSISTANT,
        generationRunId: 'prev-run-3',
        content: '',
        output: '',
        streamParts: [
          { type: 'tool-call', toolCallId: 'tc-1', toolName: 'run_tests', input: {} },
          { type: 'tool-result', toolCallId: 'tc-1', toolName: 'run_tests', output: 'ok' },
          { type: 'tool-call', toolCallId: 'tc-2', toolName: 'run_lint', input: {} },
        ],
        lifecycleStatus: 'failed',
      },
    ];
    const harness = createUseCaseHarness(history, { backend: 'acp' });
    for await (const _chunk of harness.useCase.execute({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: '',
      continueGeneration: true,
    })) {
      // consume
    }

    expect(harness.createdUserMessages).toHaveLength(0);
    expect(harness.getCapturedAcpParams().userPrompt).toContain('interrupted by an error');
    expect(harness.getCapturedAcpParams().conversationContext).toContain('Interrupted tool calls that did not produce a result: run_lint');
    expect(buildInterruptedTurnContinuationContext([history[1] as any], 'failed')).toContain('run_tests');
  });

  it('rejects continuation when the latest assistant message already completed', async () => {
    const history = [
      { id: USER_MSG_ID, role: MessageRole.USER, content: [{ type: 'text', text: 'Hi' }], lifecycleStatus: 'completed' },
      { id: ASSISTANT_MSG_ID, role: MessageRole.ASSISTANT, content: 'Hello!', output: 'Hello!', lifecycleStatus: 'completed' },
    ];
    const harness = createUseCaseHarness(history);
    const consume = async () => {
      for await (const _chunk of harness.useCase.execute({
        conversationId: CONVERSATION_ID,
        agentId: AGENT_ID,
        userPrompt: '',
        continueGeneration: true,
      })) {
        // consume
      }
    };
    await expect(consume()).rejects.toThrow('CONVERSATION_NOT_RESUMABLE');
    expect(harness.createdAssistantMessages).toHaveLength(0);
  });

  it('merges adjacent assistant messages produced by repeated Stop -> Play continuations', () => {
    const input: ModelMessage[] = [
      { role: 'user', content: 'Write a poem' },
      { role: 'assistant', content: 'Line 1\n' },
      { role: 'assistant', content: [{ type: 'text', text: 'Line 2\n' }] },
      { role: 'user', content: 'Continue' },
    ];
    const merged = mergeAdjacentAssistantMessages(input);
    expect(merged).toHaveLength(3);
    expect(merged[1]).toEqual({
      role: 'assistant',
      content: [
        { type: 'text', text: 'Line 1\n' },
        { type: 'text', text: 'Line 2\n' },
      ],
    });
  });

  it('validates resumability and active-run exclusivity in ConversationGenerationRunService.continueGeneration', async () => {
    const rows = new Map<string, Record<string, unknown>>();
    const runRepo = {
      upsert: async (data: Record<string, unknown>) => {
        rows.set(String(data.id), { ...data });
        return data;
      },
      update: async (id: string, data: Record<string, unknown>) => {
        rows.set(id, { ...(rows.get(id) ?? { id }), ...data });
      },
      findById: async (id: string) => rows.get(id) ?? null,
      findActiveByConversationId: async () => null,
      findLatestByConversationId: async (conversationId: string) => [...rows.values()].reverse().find((row) => row.conversationId === conversationId) ?? null,
    };

    let persistedMessages: any[] = [
      { id: USER_MSG_ID, role: MessageRole.USER, content: 'Hello', lifecycleStatus: 'completed' },
      { id: ASSISTANT_MSG_ID, role: MessageRole.ASSISTANT, content: 'Done', lifecycleStatus: 'completed' },
    ];

    let capturedContinueInput: any;
    const service = new ConversationGenerationRunService(
      {
        async *execute(input: any) {
          capturedContinueInput = input;
          yield { type: 'text-delta', text: 'resumed' };
          return 'resumed';
        },
      } as any,
      runRepo as any,
      { acquireGeneration: () => undefined, releaseGeneration: () => undefined } as any,
      { cancelPending: () => undefined, getPending: () => null } as any,
      createLogger(),
      undefined,
      undefined,
      undefined,
      undefined,
      {
        findHistoryPageByConversationId: async () => ({ messages: persistedMessages, nextCursor: null }),
        findAssistantByGenerationRunId: async () => null,
      } as any,
    );

    await expect(service.continueGeneration({ conversationId: CONVERSATION_ID, agentId: AGENT_ID })).rejects.toThrow(BadRequestException);

    persistedMessages = [
      { id: USER_MSG_ID, role: MessageRole.USER, content: 'Hello', lifecycleStatus: 'completed' },
      { id: ASSISTANT_MSG_ID, role: MessageRole.ASSISTANT, content: 'Partial', lifecycleStatus: 'cancelled' },
    ];

    const started = await service.continueGeneration({ conversationId: CONVERSATION_ID, agentId: AGENT_ID });
    expect(started.conversationId).toBe(CONVERSATION_ID);
    expect(capturedContinueInput?.continueGeneration).toBe(true);
    expect(capturedContinueInput?.userPrompt).toBe('');

    // Reject if a run is currently active
    let releaseRun!: () => void;
    const blockingService = new ConversationGenerationRunService(
      {
        async *execute() {
          await new Promise<void>((resolve) => {
            releaseRun = resolve;
          });
          return '';
        },
      } as any,
      runRepo as any,
      { acquireGeneration: () => undefined, releaseGeneration: () => undefined } as any,
      { cancelPending: () => undefined, getPending: () => null } as any,
      createLogger(),
      undefined,
      undefined,
      undefined,
      undefined,
      {
        findHistoryPageByConversationId: async () => ({ messages: persistedMessages, nextCursor: null }),
        findAssistantByGenerationRunId: async () => null,
      } as any,
    );
    await blockingService.continueGeneration({ conversationId: CONVERSATION_ID, agentId: AGENT_ID });
    await expect(blockingService.continueGeneration({ conversationId: CONVERSATION_ID, agentId: AGENT_ID })).rejects.toThrow(ConflictException);
    releaseRun();
  });
});

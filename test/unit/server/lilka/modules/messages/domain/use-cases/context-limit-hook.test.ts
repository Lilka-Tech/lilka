import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { describe, expect, it, mock } from 'bun:test';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { PrepareConversationContextUseCase } from '@/server/lilka/messages/domain/use-cases/prepare-conversation-context.use-case';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';

function fixture(tokens: number, actualBudget = false, checkpoint: any = null, limitEnabled = true) {
  const events: Array<{ event: any; state: any }> = [];
  const compact = mock(async () => ({ id: 'checkpoint', summary: 'summary' }));
  const content = new HookContentStore();
  const bound = mock(() => ({ history: [{ id: 'recent' }], excluded: [{ id: 'old' }] }));
  const actualWindow = new ConversationHistoryWindowService(
    { lilkaAiHistoryMaxMessages: 100, lilkaAiHistoryContextReserveTokens: 0 } as any,
    { info() {} } as any,
  );
  const service = new PrepareConversationContextUseCase(
    actualBudget
      ? actualWindow
      : ({ estimateMessagesTokens: () => tokens, estimatePromptTokens: () => 0, estimateTextTokens: () => 0, boundWithExclusions: bound } as any),
    { findHistoryByConversationId: async () => [{ id: 'old' }, { id: 'recent' }, { id: 'latest' }], markMessagesExcludedFromContext: async () => {} } as any,
    { findActiveBounded: async () => checkpoint } as any,
    { compact } as any,
    { getModelInstanceAsync: async () => ({}) } as any,
    { info() {}, warn() {} } as any,
    {
      execute: async (event: any, state: any) => {
        events.push({ event, state });
        return event.operationKind === 'compression' && (event.eventName !== 'context_limit_reached' || limitEnabled)
          ? { ...state, context: { ...state.context, messages: content.put('compression-selected') } }
          : state;
      },
    } as any,
    content,
  );
  const input = {
    contextOwner: new ContextSourceOwner(),
    conversationId: 'conversation' as any,
    projectId: 'project' as any,
    generationRunId: 'run',
    strategy: AgentContextStrategy.COMPACTION,
    history: [
      { id: 'old', content: 'old' },
      { id: 'recent', content: 'recent' },
    ] as any,
    currentPrompt: [],
    model: { contextWindow: 10000 } as any,
  };
  Object.defineProperty(input, "durableHistory", { enumerable: true, get: () => input.history });
  return { service, input, events, compact, bound };
}

describe('configured context limit Hook', () => {
  it('emits the configured 70% threshold before automatic compression, with usage and scope', async () => {
    const test = fixture(7000);
    await test.service.execute(test.input);
    expect(test.events[0]).toMatchObject({
      event: { eventName: 'context_limit_reached', projectId: 'project', runId: 'run' },
      state: { context: { tokenCount: 7000, limitTokens: 7000, contextWindow: 10000, conversationId: 'conversation' } },
    });
    expect(test.events[0]!.state.context.sourceText).toContain('old');
    expect(test.compact).toHaveBeenCalledTimes(1);
  });

  it('retains history below the threshold instead of compressing prematurely due to summary reserve', async () => {
    const test = fixture(6999);
    const result = await test.service.execute(test.input);
    expect(result.history).toEqual(test.input.history);
    expect(test.events).toEqual([]);
    expect(test.bound).not.toHaveBeenCalled();
    expect(test.compact).not.toHaveBeenCalled();
  });

  it('runs the limit Hook for sliding-window agents and counts large instructions before dropping history', async () => {
    const test = fixture(0, true);
    await test.service.execute({ ...test.input, strategy: AgentContextStrategy.SLIDING_WINDOW, contextOverhead: ['system instructions '.repeat(900)] });
    const limit = test.events.find(({ event }) => event.eventName === 'context_limit_reached');
    expect(limit?.state.context.tokenCount).toBeGreaterThanOrEqual(7000);
    expect(limit?.state.context.limitTokens).toBe(7000);
    expect(test.compact).toHaveBeenCalledTimes(1);
  });

  it('keeps a Hook-created summary on following sliding-window turns below the limit', async () => {
    const test = fixture(100, false, { id: 'checkpoint', summary: 'decisions preserved', sourceReferences: ['message:old'] });
    const result = await test.service.execute({ ...test.input, strategy: AgentContextStrategy.SLIDING_WINDOW });
    expect(result.conversationContext).toBe('decisions preserved');
    expect(result.history.map((message) => message.id)).toEqual(['recent']);
    expect(test.events).toEqual([]);
  });

  it('does not invoke the manual compressor or drop history when the limit Hook is disabled', async () => {
    const test = fixture(7000, false, null, false);
    const result = await test.service.execute(test.input);
    expect(test.events.map(({ event }) => event.eventName)).toEqual(['context_limit_reached']);
    expect(test.compact).not.toHaveBeenCalled();
    expect(result.history).toEqual(test.input.history);
  });

  it('reports ACP pressure without invoking a manual Hook or an isolated agent when the limit Hook is disabled', async () => {
    const execute = mock(async () => ({}));
    const openConnection = mock(async () => {
      throw new Error('must not launch compressor');
    });
    const adapter = Object.create(AcpStreamAdapter.prototype);
    adapter.moduleRef = { get: (token: unknown) => (token === HookContentStore ? new HookContentStore() : { execute }) };
    adapter.openConnection = openConnection;
    await expect(
      adapter.compactWithAcp(
        { agent: { id: 'agent' }, projectId: 'project', conversationId: 'conversation' },
        { history: [], userPrompt: 'continue', previousSummary: '', accumulatedText: '', streamParts: [], limitState: { context: {} } },
      ),
    ).rejects.toThrow('ACP_CONTEXT_LIMIT_COMPRESSION_NOT_CONFIGURED');
    expect(execute).not.toHaveBeenCalled();
    expect(openConnection).not.toHaveBeenCalled();
  });

  it('does not emit a threshold event for manual compression or an unknown ACP window', async () => {
    const test = fixture(7000);
    await test.service.compactNow({ conversationId: test.input.conversationId, projectId: test.input.projectId, backend: 'model', model: test.input.model });
    expect(test.events.some(({ event }) => event.eventName === 'context_limit_reached')).toBeFalse();
    test.events.length = 0;
    await test.service.execute({ ...test.input, backend: 'acp', model: undefined });
    expect(test.events).toEqual([]);
  });
});

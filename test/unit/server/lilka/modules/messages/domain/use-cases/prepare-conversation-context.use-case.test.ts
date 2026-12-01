import { describe, expect, it, mock } from 'bun:test';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { PrepareConversationContextUseCase } from '@/server/lilka/messages/domain/use-cases/prepare-conversation-context.use-case';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('PrepareConversationContextUseCase checkpoints', () => {
  it('runs the core compressor only when the captured compression Hook selects it', async () => {
    const content = new HookContentStore();
    let selected = false;
    const compact = mock(async () => ({ id: 'checkpoint', summary: 'selected summary' }));
    const service = new TestPrepareContext(
      { estimateMessagesTokens: () => 100, boundWithExclusions: () => ({ history: [], excluded: [{ id: 'old' }] }) } as any,
      {
        findHistoryByConversationId: async () => [{ id: 'old' }, { id: 'new-1' }, { id: 'new-2' }],
        markMessagesExcludedFromContext: async () => undefined,
      } as any,
      { findActiveBounded: async () => null } as any,
      { compact } as any,
      { getModelInstanceAsync: async () => ({}) } as any,
      createPinoLoggerMock() as any,
      {
        execute: async (_event: unknown, state: Record<string, unknown>) =>
          selected ? { context: { ...(state.context as object), messages: content.put('compression-selected') } } : state,
      } as any,
      content,
    );
    const input = {
      conversationId: 'conversation-id' as any,
      projectId: 'project-id' as any,
      backend: 'model' as const,
      model: { id: 'model', name: 'Model' } as any,
    };
    expect(await service.compactNow(input)).toBeNull();
    expect(compact).not.toHaveBeenCalled();
    selected = true;
    expect(await service.compactNow(input)).toMatchObject({ summary: 'selected summary' });
    expect(compact).toHaveBeenCalledTimes(1);
  });
  it('passes the actual source and persists a delegated agent summary without a second model call', async () => {
    const content = new HookContentStore();
    const sourceTexts: string[] = [];
    const compact = mock(async (input: any) => ({ id: 'checkpoint-new', summary: input.compressionSummary }));
    const resolveModel = mock(async () => {
      throw new Error('must not call the model twice');
    });
    const service = new TestPrepareContext(
      { estimateMessagesTokens: () => 100 } as any,
      {
        findHistoryByConversationId: async () => [
          { id: 'old-user', role: 'user', content: 'verified source' },
          { id: 'old-assistant', role: 'assistant', output: 'pwd /workspace' },
          { id: 'latest-user' },
          { id: 'latest-assistant' },
        ],
        markMessagesExcludedFromContext: async () => undefined,
      } as any,
      { findActiveBounded: async () => ({ id: 'previous', summary: 'previous decisions', sourceReferences: [] }) } as any,
      { compact } as any,
      { getModelInstanceAsync: resolveModel } as any,
      createPinoLoggerMock() as any,
      {
        execute: async (event: any, state: Record<string, any>) => {
          if (event.boundary !== 'context' || event.phase !== 'before') return state;
          sourceTexts.push(state.context.sourceText);
          return { context: { messages: content.put(JSON.stringify({ kind: 'compression-result', summary: 'agent handoff summary' })) } };
        },
      } as any,
      content,
    );
    const result = await service.compactNow({
      conversationId: 'conversation-id' as any,
      projectId: 'project-id' as any,
      agentId: 'agent-id' as any,
      backend: 'model',
      model: { id: 'model', name: 'Model' } as any,
      focusInstruction: 'keep evidence',
    });
    expect(result?.summary).toBe('agent handoff summary');
    expect(sourceTexts[0]).toContain('verified source');
    expect(sourceTexts[0]).toContain('pwd /workspace');
    expect(sourceTexts[0]).toContain('previous decisions');
    expect(sourceTexts[0]).toContain('keep evidence');
    expect(resolveModel).not.toHaveBeenCalled();
    expect(compact.mock.calls[0]?.[0].compressionSummary).toBe('agent handoff summary');
  });

  it('does not apply a delegated summary that fails consumer validation', async () => {
    const content = new HookContentStore();
    const compact = mock(async () => ({ id: 'checkpoint-new', summary: 'should not apply' }));
    const service = new TestPrepareContext(
      { estimateMessagesTokens: () => 100 } as any,
      {
        findHistoryByConversationId: async () => [{ id: 'old-user', role: 'user', content: 'tiny' }],
        markMessagesExcludedFromContext: async () => undefined,
      } as any,
      { findActiveBounded: async () => ({ id: 'previous', summary: 'keep me', sourceReferences: [] }) } as any,
      { compact } as any,
      { getModelInstanceAsync: async () => ({}) } as any,
      createPinoLoggerMock() as any,
      {
        execute: async (event: any, state: Record<string, any>) => {
          if (event.boundary !== 'context' || event.phase !== 'before') return state;
          const oversized = 'x'.repeat(200);
          return { context: { messages: content.put(JSON.stringify({ kind: 'compression-result', summary: oversized })) } };
        },
      } as any,
      content,
    );
    const checkpoint = await service.compactNow({
      conversationId: 'conversation-id' as any,
      projectId: 'project-id' as any,
      backend: 'model',
      model: { id: 'model', name: 'Model' } as any,
    });
    expect(checkpoint).toMatchObject({ id: 'previous', summary: 'keep me' });
    expect(compact).not.toHaveBeenCalled();
  });

  it('manually compacts eligible history while retaining the latest complete turn for model and ACP conversations', async () => {
    const history = ['old-user', 'old-assistant', 'latest-user', 'latest-assistant'].map((id) => ({ id, content: id }));
    const compacted: string[][] = [];
    const exclusions: string[][] = [];
    const service = new TestPrepareContext(
      {} as any,
      {
        findHistoryByConversationId: async () => history,
        markMessagesExcludedFromContext: async (ids: string[]) => exclusions.push(ids),
      } as any,
      { findActiveBounded: async () => null } as any,
      {
        compact: async (input: any) => {
          compacted.push(input.messages.map((message: any) => message.id));
          return { id: 'checkpoint', summary: 'summary' };
        },
      } as any,
      { getModelInstanceAsync: async () => ({}) } as any,
      createPinoLoggerMock() as any,
    );

    await service.compactNow({ conversationId: 'conversation-id' as any, backend: 'model', model: { id: 'model', name: 'Model' } as any });
    await service.compactNow({ conversationId: 'conversation-id' as any, backend: 'acp' });

    expect(compacted).toEqual([
      ['old-user', 'old-assistant'],
      ['old-user', 'old-assistant'],
    ]);
    expect(exclusions).toEqual([
      ['old-user', 'old-assistant'],
      ['old-user', 'old-assistant'],
    ]);
  });

  it('forwards the manual focus instruction to compaction and omits it on the automatic path', async () => {
    const history = ['old-user', 'old-assistant', 'latest-user', 'latest-assistant'].map((id) => ({ id, content: id }));
    const focusValues: Array<string | undefined> = [];
    const service = new TestPrepareContext(
      {
        boundWithExclusions: () => ({
          history: [{ id: 'latest-assistant', content: 'latest-assistant' }],
          excluded: [{ id: 'old-user', content: 'old-user' }],
        }),
      } as any,
      {
        findHistoryByConversationId: async () => history,
        markMessagesExcludedFromContext: async () => undefined,
      } as any,
      { findActiveBounded: async () => null } as any,
      {
        compact: async (input: any) => {
          focusValues.push(input.focusInstruction);
          return { id: 'checkpoint', summary: 'summary' };
        },
      } as any,
      { getModelInstanceAsync: async () => ({}) } as any,
      createPinoLoggerMock() as any,
    );

    await service.compactNow({
      conversationId: 'conversation-id' as any,
      backend: 'model',
      model: { id: 'model', name: 'Model' } as any,
      focusInstruction: 'Foque na fase de testes de smoke',
    });
    await service.execute(
      completeHistoryFixture({
        conversationId: 'conversation-id' as any,
        strategy: AgentContextStrategy.COMPACTION,
        history: [{ id: 'latest-assistant', content: 'latest-assistant' }] as any,
        currentPrompt: [{ type: 'text', text: 'continue' }],
        backend: 'model',
        model: { id: 'model', name: 'Model', contextWindow: 1000 } as any,
      }),
    );

    expect(focusValues[0]).toBe('Foque na fase de testes de smoke');
    expect(focusValues[1]).toBeUndefined();
  });
  it('forces sliding window and never calls compaction when Intelligence disables it globally', async () => {
    const compact = mock(async () => {
      throw new Error('must not compact');
    });
    const service = new TestPrepareContext(
      { boundWithExclusions: () => ({ history: [], excluded: [] }), boundByCount: () => ({ history: [], excluded: [] }) } as never,
      { markMessagesExcludedFromContext: async () => undefined } as never,
      { findActiveBounded: async () => null } as never,
      { compact } as never,
      {} as never,
      { info() {}, warn() {} } as never,
      { resolve: async () => ({ enabled: false }) } as never,
    );
    await service.execute(
      completeHistoryFixture({
        conversationId: crypto.randomUUID() as never,
        strategy: AgentContextStrategy.COMPACTION,
        history: [],
        currentPrompt: [],
        backend: 'model',
        model: { contextWindow: 1000 } as never,
      }),
    );
    expect(compact).not.toHaveBeenCalled();
  });
  it('sends only the bounded tail for sliding window and excludes old messages without deleting them', async () => {
    const old = { id: 'message-1', content: 'old message' } as any;
    const recent = { id: 'message-2', content: 'recent message' } as any;
    const exclusions: Array<{ ids: string[]; reason: string }> = [];
    const service = new TestPrepareContext(
      {
        boundWithExclusions: () => ({ history: [recent], excluded: [old] }),
      } as any,
      {
        markMessagesExcludedFromContext: async (ids: string[], reason: string) => exclusions.push({ ids, reason }),
      } as any,
      { findActiveBounded: async () => null } as any,
      {
        compact: async () => {
          throw new Error('sliding window must not compact');
        },
      } as any,
      {} as any,
      createPinoLoggerMock() as any,
    );

    const result = await service.execute(
      completeHistoryFixture({
        conversationId: 'conversation-id' as any,
        strategy: AgentContextStrategy.SLIDING_WINDOW,
        history: [old, recent],
        currentPrompt: [{ type: 'text', text: 'continue' }],
        model: { id: 'model-1', name: 'Qwen' } as any,
      }),
    );

    expect(result).toEqual({ history: [recent] });
    expect(exclusions).toEqual([{ ids: ['message-1'], reason: AgentContextStrategy.SLIDING_WINDOW }]);
  });

  it('sends the checkpoint summary plus the bounded tail for compaction and records only compacted sources as excluded', async () => {
    const old = { id: 'message-1', content: 'old message' } as any;
    const recent = { id: 'message-2', content: 'recent message' } as any;
    const exclusions: Array<{ ids: string[]; reason: string }> = [];
    let compactedMessages: any[] = [];
    const service = new TestPrepareContext(
      {
        boundWithExclusions: () => ({ history: [recent], excluded: [old] }),
      } as any,
      {
        markMessagesExcludedFromContext: async (ids: string[], reason: string) => exclusions.push({ ids, reason }),
      } as any,
      { findActiveBounded: async () => null } as any,
      {
        compact: async (input: any) => {
          compactedMessages = input.messages;
          return { summary: 'durable summary' };
        },
      } as any,
      { getModelInstanceAsync: async () => ({}) } as any,
      createPinoLoggerMock() as any,
    );

    const result = await service.execute(
      completeHistoryFixture({
        conversationId: 'conversation-id' as any,
        strategy: AgentContextStrategy.COMPACTION,
        history: [old, recent],
        currentPrompt: [{ type: 'text', text: 'continue' }],
        model: { id: 'model-1', name: 'Qwen' } as any,
      }),
    );

    expect(result.history).toEqual([recent]);
    expect(result.conversationContext).toContain('durable summary');
    expect(compactedMessages).toEqual([old]);
    expect(exclusions).toEqual([{ ids: ['message-1'], reason: AgentContextStrategy.COMPACTION }]);
  });

  it('uses the active append-only checkpoint as the effective conversation summary', async () => {
    const history = [{ id: 'message-2', content: 'recent message' }] as any[];
    const service = new TestPrepareContext(
      {
        boundWithExclusions: () => ({ history, excluded: [] }),
      } as any,
      { markMessagesExcludedFromContext: async () => undefined } as any,
      {
        findActiveBounded: async () => ({
          id: 'checkpoint-2',
          ownerType: 'conversation',
          ownerId: 'conversation-id',
          version: 2,
          summary: 'authoritative checkpoint summary',
        }),
      } as any,
      { compact: async () => undefined } as any,
      {} as any,
      createPinoLoggerMock() as any,
    );

    const result = await service.execute(
      completeHistoryFixture({
        conversationId: 'conversation-id' as any,
        strategy: AgentContextStrategy.COMPACTION,
        history: history as any,
        currentPrompt: [{ type: 'text', text: 'continue' }],
        model: { id: 'model-1', name: 'Qwen' } as any,
      }),
    );

    expect(result.history).toEqual(history);
    expect(result.conversationContext).toContain('authoritative checkpoint summary');
  });

  it('leaves ACP history intact for token-aware compaction by the ACP adapter', async () => {
    const old = { id: 'message-1', content: 'old message' } as any;
    const recent = { id: 'message-2', content: 'recent message' } as any;
    let modelResolutionAttempted = false;
    const service = new TestPrepareContext(
      {
        boundByCount: () => ({ history: [recent], excluded: [old] }),
      } as any,
      { markMessagesExcludedFromContext: async () => undefined } as any,
      { findActiveBounded: async () => null } as any,
      {
        compact: async (input: any) => ({
          id: 'checkpoint-acp',
          summary: 'ACP handoff',
          modelMetadata: input.modelMetadata,
        }),
      } as any,
      {
        getModelInstanceAsync: async () => {
          modelResolutionAttempted = true;
          return {};
        },
      } as any,
      createPinoLoggerMock() as any,
    );

    const result = await service.execute(
      completeHistoryFixture({
        conversationId: 'conversation-id' as any,
        strategy: AgentContextStrategy.COMPACTION,
        history: [old, recent],
        currentPrompt: [{ type: 'text', text: 'continue' }],
        backend: 'acp',
      }),
    );

    expect(result.history).toEqual([old, recent]);
    expect(result.conversationContext).toBeUndefined();
    expect(result.checkpoint).toBeUndefined();
    expect(modelResolutionAttempted).toBeFalse();
  });

  it('rebuilds the first compaction from durable history after sliding-window exclusions', async () => {
    const previouslyExcluded = { id: 'message-1', content: 'old', contextExcluded: true, contextExclusionReason: AgentContextStrategy.SLIDING_WINDOW } as any;
    const recent = { id: 'message-2', content: 'recent', contextExcluded: false } as any;
    let compacted: any[] = [];
    const service = new TestPrepareContext(
      {
        boundWithExclusions: (input: any) => ({ history: [recent], excluded: [input.history[0]] }),
      } as any,
      { markMessagesExcludedFromContext: async () => undefined } as any,
      { findActiveBounded: async () => null } as any,
      {
        compact: async (input: any) => {
          compacted = input.messages;
          return { id: 'checkpoint-rebuilt', summary: 'rebuilt summary' };
        },
      } as any,
      { getModelInstanceAsync: async () => ({}) } as any,
      createPinoLoggerMock() as any,
    );

    await service.execute(
      completeHistoryFixture({
        conversationId: 'conversation-id' as any,
        strategy: AgentContextStrategy.COMPACTION,
        history: [recent],
        durableHistory: [previouslyExcluded, recent],
        currentPrompt: [{ type: 'text', text: 'continue' }],
        backend: 'model',
        model: { id: 'model-1', name: 'Qwen' } as any,
      }),
    );

    expect(compacted).toEqual([previouslyExcluded]);
  });

  it('does not reuse an active checkpoint whose source was superseded by a revision', async () => {
    const superseded = {
      id: 'message-old',
      content: 'stale instruction',
      supersededAt: new Date(),
      contextExclusionReason: 'superseded_by_revision',
    } as any;
    const canonical = { id: 'message-new', content: 'corrected instruction' } as any;
    let existingCheckpoint: unknown = 'not-called';
    const service = new TestPrepareContext(
      { boundWithExclusions: () => ({ history: [], excluded: [canonical] }) } as any,
      { markMessagesExcludedFromContext: async () => undefined } as any,
      {
        findActiveBounded: async () => ({ id: 'stale-checkpoint', summary: 'stale summary', sourceReferences: ['message:message-old'] }),
      } as any,
      {
        compact: async (input: any) => {
          existingCheckpoint = input.existingCheckpoint;
          return { id: 'replacement-checkpoint', summary: 'corrected summary' };
        },
      } as any,
      { getModelInstanceAsync: async () => ({}) } as any,
      createPinoLoggerMock() as any,
    );

    const result = await service.execute(
      completeHistoryFixture({
        conversationId: 'conversation-id' as any,
        strategy: AgentContextStrategy.COMPACTION,
        history: [canonical],
        durableHistory: [superseded, canonical],
        currentPrompt: [{ type: 'text', text: 'continue' }],
        model: { id: 'model-1', name: 'Qwen' } as any,
      }),
    );

    expect(existingCheckpoint).toBeNull();
    expect(result.conversationContext).toContain('corrected summary');
  });
});

describe('manual compaction feedback', () => {
  it('reports no_op with the existing checkpoint and leaves the latest turn intact', async () => {
    const checkpoint = { id: 'existing', reason: 'conversation-context-window-fallback', sourceReferences: [], summary: 'prior summary' };
    let writes = 0;
    const service = new TestPrepareContext(
      {} as any,
      {
        findHistoryByConversationId: async () => [{ id: 'user-latest' }, { id: 'assistant-latest' }],
        markMessagesExcludedFromContext: async () => {
          writes += 1;
        },
      } as any,
      { findActiveBounded: async () => checkpoint } as any,
      {} as any,
      {} as any,
      createPinoLoggerMock() as any,
    );
    expect(await service.compactNowResult({ conversationId: 'conversation' as any, backend: 'model' })).toEqual({
      status: 'no_op',
      strategy: null,
      checkpoint,
    });
    expect(writes).toBe(0);
  });
  it.each([
    ['conversation-context-window-fallback', undefined, 'fallback'],
    ['conversation-context-window', 'model-call-a', 'llm'],
    ['conversation-context-window', undefined, 'hook'],
  ])('reports observed strategy from the resulting checkpoint (%s)', async (reason, modelCallId, strategy) => {
    const content = new HookContentStore();
    const checkpoint = { id: 'new-checkpoint', reason, modelCallId, summary: 'summary', sourceReferences: [] };
    const excluded: string[][] = [];
    const service = new TestPrepareContext(
      { estimateMessagesTokens: () => 100 } as any,
      {
        findHistoryByConversationId: async () => ['old-user', 'old-assistant', 'latest-user', 'latest-assistant'].map((id) => ({ id, content: id })),
        markMessagesExcludedFromContext: async (ids: string[]) => {
          excluded.push(ids);
        },
      } as any,
      { findActiveBounded: async () => null } as any,
      { compact: async () => checkpoint } as any,
      {} as any,
      createPinoLoggerMock() as any,
      {
        execute: async (event: any, state: any) =>
          event.boundary === 'context' && event.phase === 'before'
            ? { context: { messages: content.put(JSON.stringify({ kind: 'compression-result', summary: 'summary' })) } }
            : state,
      } as any,
      content,
    );
    expect(await service.compactNowResult({ conversationId: 'conversation' as any, projectId: 'project' as any, backend: 'model' })).toMatchObject({
      status: 'completed',
      strategy,
      checkpoint,
    });
    expect(excluded).toEqual([['old-user', 'old-assistant']]);
  });
});

// These unit cases already supply the complete durable fixture in memory.
// File-SQLite lazy lookup/projection is exercised by history-sql.test.ts.
function completeHistoryFixture<T extends { history: unknown[]; durableHistory?: unknown[] }>(input: T) {
  return { ...input, contextOwner: new ContextSourceOwner(), durableHistory: input.durableHistory ?? input.history };
}

class TestPrepareContext extends PrepareConversationContextUseCase {
  constructor(...args: ConstructorParameters<typeof PrepareConversationContextUseCase>) {
    const checkpoint = args[2] as any;
    checkpoint.findActiveIdentity ??= checkpoint.findActiveBounded;
    super(...args);
  }
}

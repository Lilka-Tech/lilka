import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { createStreamUiState, parseStreamUiEvent, reduceStreamEventState } from '@/client/lilka/utils/stream';

type StreamHandlers = {
  onData: (streamPart: unknown) => void;
  onError: (err: unknown) => void;
  onComplete: () => void;
};

let handlers: StreamHandlers | null = null;
const unsubscribeMock = mock(() => {});
const cancelGenerationMock = mock(async (_input: unknown) => ({}));
const queryActiveGenerationMock = mock(async (_input: unknown) => null);
const queryConversationGenerationRunMock = mock(async (_input: unknown) => null);
const startGenerationMock = mock(async (_input: unknown) => ({
  runId: '019b96d2-8488-7c5f-9a91-7e39bb11d950',
  conversationId: '019b96d2-8488-7c5f-9a91-7e39bb11d951',
  agentId: '019b96d2-8488-7c5f-9a91-7e39bb11d952',
  status: 'running',
  startedAt: new Date().toISOString(),
}));
const subscribeMock = mock((_input: unknown, nextHandlers: StreamHandlers) => {
  handlers = nextHandlers;
  return { unsubscribe: unsubscribeMock };
});

mock.module('@/client/lilka/service', () => ({
  trpcClient: {
    messageRouter: {
      startConversationGeneration: {
        mutate: startGenerationMock,
      },
      subscribeConversationGeneration: {
        subscribe: subscribeMock,
      },
      cancelConversationGeneration: {
        mutate: cancelGenerationMock,
      },
      queryActiveConversationGeneration: {
        query: queryActiveGenerationMock,
      },
      queryConversationGenerationRun: {
        query: queryConversationGenerationRunMock,
      },
    },
  },
}));

const { executeStream } = require('@/client/lilka/utils/stream') as typeof import('@/client/lilka/utils/stream');

async function expectSettled(promise: Promise<void> | undefined) {
  expect(promise).toBeDefined();
  const result = await Promise.race([promise?.then(() => 'settled' as const), new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), 50))]);
  expect(result).toBe('settled');
}

async function waitForSubscription() {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
    if (handlers) return;
  }
}

async function waitForSubscribeCallCount(count: number) {
  for (let i = 0; i < 20; i += 1) {
    await Promise.resolve();
    if (subscribeMock.mock.calls.length >= count) return;
  }
}

describe('stream utility', () => {
  beforeEach(() => {
    handlers = null;
    startGenerationMock.mockClear();
    cancelGenerationMock.mockClear();
    queryActiveGenerationMock.mockClear();
    queryConversationGenerationRunMock.mockClear();
    subscribeMock.mockClear();
    unsubscribeMock.mockClear();
  });

  it('exports executeStream function', () => {
    expect(typeof executeStream).toBe('function');
  });

  it('forwards cognitive operation events from the subscription to activity consumers without adding response text', async () => {
    const onStreamEvent = mock();
    const onChunk = mock();
    const controller = executeStream({ input: { userPrompt: 'inspect intelligence' }, onStreamEvent, onChunk });
    await waitForSubscription();
    const event = { type: 'cognitive-operation', eventId: 'one', payload: { operation: 'loop', source: 'explicit', outcome: 'completed' } };
    handlers?.onData(event);
    handlers?.onComplete();
    await expectSettled(controller.promise);
    expect(onStreamEvent).toHaveBeenCalledWith(event);
    expect(onChunk).not.toHaveBeenCalled();
  });

  it('cleans up and resolves exactly once when cancelled', async () => {
    const onError = mock();
    const controller = executeStream({
      input: { userPrompt: 'build it' },
      onError,
    });
    await waitForSubscription();

    controller.cancel();
    controller.cancel();
    handlers?.onComplete();

    await expectSettled(controller.promise);
    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
    expect(cancelGenerationMock).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    expect((onError.mock.calls[0]?.[0] as Error).message).toBe('Cancelled by user');
  });

  it('cancels the detached run when cancellation happens before subscription attaches', async () => {
    let releaseStart!: () => void;
    const startReleased = new Promise<void>((resolve) => {
      releaseStart = resolve;
    });
    startGenerationMock.mockImplementationOnce(async () => {
      await startReleased;
      return {
        runId: '019b96d2-8488-7c5f-9a91-7e39bb11d953',
        conversationId: '019b96d2-8488-7c5f-9a91-7e39bb11d951',
        agentId: '019b96d2-8488-7c5f-9a91-7e39bb11d952',
        status: 'running',
        startedAt: new Date().toISOString(),
      };
    });

    const controller = executeStream({
      input: { userPrompt: 'build it' },
      onError: mock(),
    });

    controller.cancel();
    releaseStart();
    await expectSettled(controller.promise);
    await Promise.resolve();

    expect(cancelGenerationMock).toHaveBeenCalledWith({
      runId: '019b96d2-8488-7c5f-9a91-7e39bb11d953',
      conversationId: '019b96d2-8488-7c5f-9a91-7e39bb11d951',
    });
    expect(subscribeMock).not.toHaveBeenCalled();
  });

  it('cleans up and resolves exactly once when the stream errors', async () => {
    const onError = mock();
    const controller = executeStream({
      input: { userPrompt: 'build it' },
      onError,
    });
    await waitForSubscription();

    handlers?.onError(new Error('upstream failed'));
    handlers?.onComplete();

    await expectSettled(controller.promise);
    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    expect((onError.mock.calls[0]?.[0] as Error).message).toBe('upstream failed');
  });

  it('cleans up and resolves exactly once when completed', async () => {
    const onError = mock();
    const onChunk = mock();
    const controller = executeStream({
      input: { userPrompt: 'build it' },
      onChunk,
      onError,
    });
    await waitForSubscription();

    handlers?.onData({ type: 'text-delta', text: 'done' });
    handlers?.onComplete();
    handlers?.onError(new Error('late error'));

    await expectSettled(controller.promise);
    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
    expect(onChunk).toHaveBeenCalledWith('done');
    expect(onError).not.toHaveBeenCalled();
  });

  it('reattaches from the next event when the observer completes before the run finishes', async () => {
    const onChunk = mock();
    queryActiveGenerationMock.mockImplementationOnce(async () => ({
      runId: '019b96d2-8488-7c5f-9a91-7e39bb11d950',
      conversationId: '019b96d2-8488-7c5f-9a91-7e39bb11d951',
      agentId: '019b96d2-8488-7c5f-9a91-7e39bb11d952',
      status: 'running',
      startedAt: new Date().toISOString(),
    }));
    queryActiveGenerationMock.mockImplementationOnce(async () => null);

    const controller = executeStream({
      input: { userPrompt: 'build it' },
      onChunk,
    });
    await waitForSubscription();

    handlers?.onData({ type: 'text-delta', text: 'first' });
    handlers?.onComplete();
    await waitForSubscribeCallCount(2);

    expect(subscribeMock).toHaveBeenCalledTimes(2);
    expect(subscribeMock.mock.calls[1]?.[0]).toMatchObject({ fromEventIndex: 1 });

    handlers?.onData({ type: 'text-delta', text: 'second' });
    handlers?.onComplete();

    await expectSettled(controller.promise);
    expect(onChunk.mock.calls.map((call) => call[0])).toEqual(['first', 'second']);
  });

  it('forwards all reducer-supported model stream event variants', async () => {
    const onStreamEvent = mock();
    const controller = executeStream({
      input: { userPrompt: 'build it' },
      onStreamEvent,
    });
    await waitForSubscription();

    handlers?.onData({ type: 'reasoning', text: 'thinking' });
    handlers?.onData({ type: 'tool-output-available', toolName: 'read', output: 'done' });
    handlers?.onData({ type: 'tool-error', toolName: 'read', error: 'failed' });
    handlers?.onData({ type: 'tool-output-error', toolName: 'read', errorText: 'nope' });
    handlers?.onData({ type: 'tool-output-denied', toolName: 'read' });
    handlers?.onData({ type: 'context-compaction-started', activityId: 'compact-1', scope: 'preflight', iteration: 1 });
    handlers?.onComplete();

    await expectSettled(controller.promise);
    expect(onStreamEvent).toHaveBeenCalledTimes(6);
  });
});

describe('common stream event state machine', () => {
  it('preserves repeated initial tokens and longer continuation deltas', () => {
    const state = createStreamUiState();
    for (const text of ['a', 'a', 'b', ' and a longer continuation']) {
      reduceStreamEventState(state, { type: 'text-delta', text });
    }
    expect(state.text).toBe('aab and a longer continuation');
    expect(state.parts[0]).toMatchObject({ type: 'text', text: state.text });
    for (const text of ['a', 'a', 'b', 'longer continuation']) {
      reduceStreamEventState(state, { type: 'reasoning-delta', text });
    }
    expect(state.reasoning).toBe('aablonger continuation');
  });

  it('preserves ordered text, reasoning and tool parts', () => {
    const state = createStreamUiState();

    reduceStreamEventState(state, { type: 'text-delta', text: 'Hello ' });
    reduceStreamEventState(state, { type: 'reasoning-start' });
    reduceStreamEventState(state, { type: 'reasoning-delta', text: 'think' });
    reduceStreamEventState(state, { type: 'reasoning-end' });
    reduceStreamEventState(state, { type: 'tool-call', toolName: 'search', args: { q: 'lilka' }, toolCallId: 'call-1' });
    reduceStreamEventState(state, { type: 'tool-result', toolName: 'search', result: 'found', toolCallId: 'call-1' });
    reduceStreamEventState(state, { type: 'text-delta', text: 'world' });

    expect(state.text).toBe('Hello world');
    expect(state.parts.map((part) => part.type)).toEqual(['text', 'reasoning', 'tool-call', 'text']);
    expect(state.toolCalls[0].out).toBe('found');
  });

  it('merges duplicate text deltas and tool updates', () => {
    const state = createStreamUiState();

    reduceStreamEventState(state, { type: 'text-delta', text: 'A' });
    reduceStreamEventState(state, { type: 'text-delta', text: 'B' });
    reduceStreamEventState(state, { type: 'tool-call', toolName: 'read', input: 'one', id: 'tool-1' });
    reduceStreamEventState(state, { type: 'tool-call', toolName: 'read', input: 'two', id: 'tool-1' });

    expect(state.parts).toHaveLength(2);
    expect(state.parts[0]).toEqual({ type: 'text', text: 'AB', agentName: null, stepName: null });
    expect(state.toolCalls).toHaveLength(1);
    expect(state.toolCalls[0].input).toBe('two');
  });

  it('records errors without appending synthetic render parts', () => {
    const state = createStreamUiState();

    const event = parseStreamUiEvent({ type: 'error', error: 'failed' });
    reduceStreamEventState(state, { type: 'error', error: 'failed' });

    expect(event).toMatchObject({ type: 'error', message: 'failed' });
    expect(state.parts).toEqual([]);
  });

  it('normalizes backend tool-error events as tool output failures', () => {
    const state = createStreamUiState();

    reduceStreamEventState(state, { type: 'tool-call', toolName: 'read', toolCallId: 'tool-1', input: { path: 'x' } });
    reduceStreamEventState(state, { type: 'tool-error', toolName: 'read', toolCallId: 'tool-1', error: 'boom' });

    expect(state.toolCalls[0].out).toBe('{"error":"boom"}');
    expect(state.parts[0].type).toBe('tool-call');
  });

  it('marks bare reasoning deltas as actively reasoning', () => {
    const state = createStreamUiState();

    reduceStreamEventState(state, { type: 'reasoning', text: 'thinking' });

    expect(state.isReasoning).toBe(true);
    expect(state.currentReasoningPart?.text).toBe('thinking');
  });

  it('updates one context-compaction activity from running to completed', () => {
    const state = createStreamUiState();

    reduceStreamEventState(state, { type: 'context-compaction-started', activityId: 'compact-1', scope: 'preflight', iteration: 1 });
    reduceStreamEventState(state, {
      type: 'context-compaction-completed',
      activityId: 'compact-1',
      scope: 'preflight',
      iteration: 1,
      estimatedInputTokens: 800,
      safeInputTokens: 1_000,
      summary: 'Resumo seguro',
      fallbackUsed: false,
    });

    expect(state.parts).toHaveLength(1);
    expect(state.parts[0]).toMatchObject({
      type: 'activity',
      activity: { id: 'compact-1', status: 'done', estimatedInputTokens: 800, summary: 'Resumo seguro', fallbackUsed: false },
    });
  });
});

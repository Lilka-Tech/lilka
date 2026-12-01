import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createStreamUiState, reduceStreamEventState } from '@/client/lilka/utils/stream-event-state';
import type { CognitiveOperationChunk } from '@/server/shared/types/cognitive-operation-event';

const trpcClientStub: any = new Proxy(() => Promise.resolve({ items: [], nextCursor: null }), {
  get: () => trpcClientStub,
  apply: () => Promise.resolve({ items: [], nextCursor: null }),
});
mock.module('@/client/lilka/service', () => ({
  trpc: { systemBehaviorRouter: { querySystemBehaviors: { useQuery: () => ({ data: [] }) } } },
  trpcClient: trpcClientStub,
}));

const selected: CognitiveOperationChunk = {
  type: 'cognitive-operation',
  eventId: 'memory-completed',
  payload: {
    operation: 'memory_selection',
    engine: { kind: 'model', id: '00000000-0000-4000-8000-000000000001' },
    engineName: 'Local selector',
    source: 'explicit',
    outcome: 'completed',
    summary: '2 validated selections',
  },
};
const fallback: CognitiveOperationChunk = {
  type: 'cognitive-operation',
  eventId: 'tool-fallback',
  payload: {
    operation: 'tool_selection',
    engine: selected.payload.engine,
    engineName: 'Local selector',
    destination: { kind: 'model', id: '00000000-0000-4000-8000-000000000002' },
    destinationName: 'Local writer',
    source: 'explicit',
    outcome: 'fallback',
    reason: 'timeout',
  },
};

it('shows streamed cognitive activity without a project trace and preserves it after message reload without polluting the response (CRU-26)', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    localStorage: browser.localStorage,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
  const { ConversationPresentationProvider } = await import('@/client/lilka/contexts/ConversationPresentationContext');
  const { resolveAgentMsgParts } = await import('@/client/lilka/features/chat/components/MessagesList/MessagesList');
  const state = createStreamUiState();
  const raw = [selected, fallback, fallback, { type: 'text-delta', text: 'FINAL ANSWER' }];
  for (const event of raw) reduceStreamEventState(state, event);
  expect(state.text).toBe('FINAL ANSWER');
  expect(state.parts.filter((part) => part.type === 'activity')).toHaveLength(2);
  const container = document.createElement('div');
  document.body.append(container);
  let root = createRoot(container);
  const render = (parts: typeof state.parts) =>
    act(async () =>
      root.render(
        <ConversationPresentationProvider principal="cognitive-no-project">
          <AgentMsg
            agentName="Agent"
            agentColor="blue"
            agentAvatar="A"
            body={state.text}
            parts={parts}
            executionKey="personal:cognitive"
            executionStatus="completed"
          />
        </ConversationPresentationProvider>,
      ),
    );
  try {
    await render(state.parts);
    expect(container.textContent).toContain('FINAL ANSWER');
    const toggle = [...container.querySelectorAll('button')].find((button) => button.getAttribute('aria-label')?.includes('activity details'));
    expect(toggle).toBeDefined();
    expect(toggle?.textContent).toBe('Activity');
    await act(async () => toggle?.click());
    expect(container.textContent).toContain('Memory selection');
    expect(container.textContent).toContain('2 validated selections');
    expect(container.textContent).toContain('Local selector → Local writer');
    expect(container.textContent).toContain('Engine timed out');
    expect(container.textContent).toContain('Explicit policy');
    expect(container.querySelectorAll('summary')).toHaveLength(2);
    const hydrated = resolveAgentMsgParts({ id: 'message', role: 'assistant', content: 'FINAL ANSWER', streamParts: raw, createdAt: new Date() } as never);
    expect(hydrated).toEqual(state.parts.map(({ agentName: _agent, stepName: _step, ...part }) => part));
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(hydrated as typeof state.parts);
    expect(container.textContent).toContain('Local selector → Local writer');
    expect(container.textContent).toContain('FINAL ANSWER');
    expect(container.querySelectorAll('summary')).toHaveLength(2);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});

it('rejects malformed cognitive chunks and drops unknown private fields before rendering (CRU-26)', () => {
  const state = createStreamUiState();
  reduceStreamEventState(state, { ...selected, payload: { ...selected.payload, apiKey: 'private-key', privateContext: 'private-memory' } });
  reduceStreamEventState(state, { ...fallback, eventId: '' });
  reduceStreamEventState(state, { ...fallback, payload: { ...fallback.payload, source: 'magic' } });
  expect(state.parts).toHaveLength(1);
  expect(JSON.stringify(state.parts)).not.toContain('private-key');
  expect(JSON.stringify(state.parts)).not.toContain('private-memory');
  expect(state.text).toBe('');
});

it('deduplicates persisted cognitive activity against the same journal event while retaining it without a trace (CRU-26)', async () => {
  const { expandMessageStreamToTimelineItems, expandResponsePartBatches } = await import(
    '@/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskActivityTimeline'
  );
  const message = { id: 'message', role: 'assistant', content: '', streamParts: [selected], createdAt: new Date() };
  expect(expandMessageStreamToTimelineItems(message, [], 0).items).toHaveLength(1);
  const journal = {
    id: 'journal',
    sequence: 1,
    type: 'cognitive.operation',
    occurredAt: new Date(),
    payload: { ...selected.payload, eventId: selected.eventId },
  };
  expect(expandMessageStreamToTimelineItems(message, [journal], 0).items).toHaveLength(0);
  const batch = {
    id: 'batch',
    modelCallId: 'call',
    partIndexStart: 0,
    partIndexEnd: 0,
    bodyState: 'available' as const,
    parts: [{ partIndex: 0, type: selected.type, occurredAt: new Date(), payload: selected }],
  };
  expect(expandResponsePartBatches([batch], []).items).toHaveLength(1);
  expect(expandResponsePartBatches([batch], [journal]).items).toHaveLength(0);
});

it('rehydrates the authoritative authored tool input instead of restoring a longer draft or partial buffer (CRU-15/26)', async () => {
  const { resolveAgentMsgParts } = await import('@/client/lilka/features/chat/components/MessagesList/MessagesList');
  const draft = { content: 'This is a longer draft that must never win over the configured memory writer.' };
  const authored = { content: 'Verified preference' };
  const parts = resolveAgentMsgParts({
    id: 'message',
    role: 'assistant',
    content: '',
    createdAt: new Date(),
    streamParts: [
      { type: 'tool-input-delta', toolCallId: 'write', inputTextDelta: JSON.stringify(draft) },
      { type: 'tool-call', toolCallId: 'write', toolName: 'memory_create', input: draft },
      { type: 'tool-call', toolCallId: 'write', toolName: 'memory_create', input: authored, inputReplaced: true },
      { type: 'tool-result', toolCallId: 'write', toolName: 'memory_create', output: { success: true } },
    ],
  } as never);
  expect(parts).toHaveLength(1);
  expect(parts?.[0]).toMatchObject({ type: 'tool-call', toolCall: { status: 'done' } });
  const first = parts?.[0];
  expect(first?.type === 'tool-call' ? JSON.parse(first.toolCall.input) : null).toEqual(authored);
});

import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const queryInputs: Array<Record<string, unknown>> = [];
const event = {
  id: '40000000-0000-4000-8000-000000000001',
  sequence: 1,
  type: 'cognitive.operation',
  occurredAt: '2026-09-19T12:00:00Z',
  createdAt: '2026-09-19T12:00:00Z',
  ingestedAt: '2026-09-19T12:00:00Z',
  payload: {
    operation: 'generation',
    engine: { kind: 'model', id: 'writer-a' },
    engineName: 'Writer A',
    destination: { kind: 'model', id: 'writer-b' },
    destinationName: 'Writer B',
    source: 'explicit',
    outcome: 'fallback',
    reason: 'error',
  },
};
const page = {
  events: [event],
  gapDetected: false,
  recoverySequence: null,
  hasMore: false,
  latestSequence: 1,
  totalCount: 1,
  execution: { status: 'completed' },
};
mock.module('@/client/lilka/service', () => ({
  trpc: {
    executionTraceRouter: {
      listExecutionRuns: {
        useQuery: () => ({
          data: { runs: [], nextCursor: null, totalCount: 0 },
          isFetching: false,
        }),
      },
      listExecutionEvents: {
        useQuery: (input: Record<string, unknown>) => {
          queryInputs.push(input);
          return {
            data: page,
            isLoading: false,
            isFetching: false,
            isError: false,
          };
        },
      },
      exportExecutionEvents: {
        useQuery: () => ({
          isFetching: false,
          refetch: async () => ({ data: null }),
        }),
      },
      getExecutionEventDetail: {
        useQuery: () => ({ isLoading: false, data: {} }),
      },
    },
    evalRouter: {
      promoteTraceToEvalCase: {
        useMutation: () => ({ mutate: () => undefined, isPending: false }),
      },
    },
  },
}));

it('explains persisted cognitive events and filters them through the existing event API (CRU-26)', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    Node: browser.Node,
    Element: browser.Element,
    HTMLElement: browser.HTMLElement,
    HTMLInputElement: browser.HTMLInputElement,
    Event: browser.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { ConversationDebugger } = await import('@/client/lilka/features/conversation-debugger/ConversationDebugger');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(<ConversationDebugger projectId="40000000-0000-4000-8000-000000000002" executionId="40000000-0000-4000-8000-000000000003" />),
    );
    const row = container.querySelector<HTMLButtonElement>('button[role="option"]');
    expect(row?.textContent).toContain('Generation · Fallback');
    expect(row?.textContent).toContain('Writer A → Writer B');
    expect(row?.textContent).toContain('Engine failed');
    await act(async () => row?.click());
    const details = container.querySelector('[aria-label="Cognitive operation details"]');
    expect(details?.textContent).toContain('Writer A (model:writer-a)');
    expect(details?.textContent).toContain('Writer B (model:writer-b)');
    expect(details?.textContent).toContain('Explicit policy');
    await act(async () => {
      const filter = container.querySelector<HTMLSelectElement>('select[aria-label="Filter category"]');
      if (!filter) throw new Error('Missing category filter');
      filter.value = 'cognitive';
      filter.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    expect(queryInputs.at(-1)?.types).toEqual(['cognitive.operation']);
    expect(queryInputs.at(-1)?.category).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});

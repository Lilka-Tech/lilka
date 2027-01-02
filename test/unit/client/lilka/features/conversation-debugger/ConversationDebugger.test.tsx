import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const now = new Date('2026-08-19T12:00:00Z');
const event = (sequence: number, type = 'response.text') => ({
  id: `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
  traceId: '00000000-0000-4000-8000-000000000099',
  sequence,
  type,
  payload: { text: `event-${sequence}` },
  occurredAt: now,
  ingestedAt: now,
  createdAt: now,
  spanId: `span-${sequence}`,
  parentSpanId: sequence > 1 ? `span-${sequence - 1}` : null,
  modelCallId: null,
  toolCallId: null,
  stepId: null,
  status: null,
});
const runsPage = { runs: [], nextCursor: null, totalCount: 0 };
const normalPage = {
  events: [event(1), event(2, 'tool.call.completed')],
  gapDetected: false,
  recoverySequence: null,
  hasMore: true,
  latestSequence: 2,
  totalCount: 2,
  execution: { status: 'completed' },
};
const gapTailPage = {
  events: [event(10)],
  gapDetected: true,
  recoverySequence: 10,
  hasMore: true,
  latestSequence: 15,
  totalCount: 2,
  execution: { status: 'running' },
};
const gapLivePage = { ...gapTailPage, events: [event(15)], recoverySequence: 15, hasMore: false };
const gapRecoveryPage = {
  events: [event(15, 'tool.call.completed')],
  gapDetected: false,
  recoverySequence: null,
  hasMore: false,
  latestSequence: 15,
  totalCount: 1,
  execution: { status: 'running' },
};
const gapCaughtUpPage = { ...gapRecoveryPage, events: [], totalCount: 1 };
const detailData = {
  responseBatch: null,
  modelCall: { provider: 'local' },
  checkpoint: { reason: 'context-window' },
  snapshot: { context: { safe: true } },
};

let gapMode = false;
const queryInputs: Array<Record<string, unknown>> = [];
const refetch = mock(async () => ({ data: null }));

mock.module('@/client/lilka/service', () => ({
  trpc: {
    executionTraceRouter: {
      listExecutionRuns: {
        useQuery: () => ({ data: runsPage, isFetching: false }),
      },
      listExecutionEvents: {
        useQuery: (input: Record<string, unknown>) => {
          queryInputs.push(input);
          const liveAfter = typeof input.afterSequence === 'number' ? input.afterSequence : null;
          const data = gapMode
            ? liveAfter === 10
              ? gapLivePage
              : liveAfter === 14
                ? gapRecoveryPage
                : liveAfter === 15
                  ? gapCaughtUpPage
                  : gapTailPage
            : normalPage;
          return { data, isLoading: false, isFetching: false, isError: false, error: null, refetch };
        },
      },
      exportExecutionEvents: { useQuery: () => ({ isFetching: false, refetch }) },
      getExecutionEventDetail: {
        useQuery: () => ({
          isLoading: false,
          data: detailData,
        }),
      },
    },
    evalRouter: {
      promoteTraceToEvalCase: {
        useMutation: () => ({ mutate: () => undefined, isPending: false }),
      },
    },
  },
}));

const { ConversationDebugger, debuggerEventPollInterval } =
  require('@/client/lilka/features/conversation-debugger/ConversationDebugger') as typeof import('@/client/lilka/features/conversation-debugger/ConversationDebugger');

let root: Root;
let container: HTMLDivElement;

describe('ConversationDebugger', () => {
  beforeEach(() => {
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
      KeyboardEvent: browser.KeyboardEvent,
      Blob: browser.Blob,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    container = browser.document.createElement('div') as unknown as HTMLDivElement;
    browser.document.body.append(container);
    root = createRoot(container);
    gapMode = false;
    queryInputs.length = 0;
  });

  afterEach(async () => act(async () => root.unmount()));

  it('polls only while following a visible running execution', () => {
    expect(debuggerEventPollInterval(true, true, 'running')).toBe(1_000);
    expect(debuggerEventPollInterval(false, true, 'running')).toBe(false);
    expect(debuggerEventPollInterval(true, false, 'running')).toBe(false);
    expect(debuggerEventPollInterval(true, true, 'completed')).toBe(false);
    expect(debuggerEventPollInterval(true, true, null)).toBe(1_000);
  });

  it('renders bounded tail controls, structured detail, compact back flow and keyboard selection', async () => {
    await act(async () =>
      root.render(
        createElement(ConversationDebugger, {
          projectId: '00000000-0000-4000-8000-000000000001',
          executionId: '00000000-0000-4000-8000-000000000099',
          compact: true,
        }),
      ),
    );
    expect(queryInputs[0]?.beforeSequence).toBe(Number.MAX_SAFE_INTEGER);
    expect(container.textContent).toContain('Load earlier events');
    expect(container.querySelector('[aria-label="Request"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Context"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Causality"]')).not.toBeNull();
    expect(container.textContent).toContain('Back to events');

    const back = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Back to events'));
    await act(async () => back?.click());
    const listbox = container.querySelector('[role="listbox"]') as HTMLElement;
    expect(listbox.style.display).toBe('block');
    await act(async () => listbox.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'End', bubbles: true })));
    expect(listbox.getAttribute('aria-activedescendant')).toContain('000000000002');
  });

  it('performs a concrete gap reset and resumes from the recovery sequence', async () => {
    gapMode = true;
    await act(async () =>
      root.render(
        createElement(ConversationDebugger, {
          projectId: '00000000-0000-4000-8000-000000000001',
          executionId: '00000000-0000-4000-8000-000000000099',
        }),
      ),
    );
    expect(queryInputs.some((input) => input.afterSequence === 14)).toBe(true);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Gap reconciled');
    expect(container.textContent).toContain('#15');
    expect(container.textContent).not.toContain('#10');
  });
});

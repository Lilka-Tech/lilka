import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

mock.module('@/client/lilka/contexts/ConversationPresentationContext', () => ({
  ConversationPresentationProvider: ({ children }: { children: React.ReactNode }) => children,
  useConversationPresentation: () => ({
    mode: 'detailed',
    showMetrics: false,
    setMode: () => {},
    setShowMetrics: () => {},
    expansions: {},
    setExpansions: () => {},
  }),
  usePresentationDisclosure: () => [true, () => {}] as const,
}));

it('keeps the final response visible and exposes step timing in the task timeline', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    localStorage: window.localStorage,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { ConversationPresentationProvider } = await import('@/client/lilka/contexts/ConversationPresentationContext');
  const { AgentActivityTimeline } = await import('@/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskActivityTimeline');
  const message = {
    id: 'reply',
    role: 'assistant',
    stepId: 'step',
    createdAt: '2026-09-05T00:00:08Z',
    streamParts: [
      { type: 'reasoning-delta', text: 'Backend reasoning' },
      { type: 'tool-call', toolCallId: 'tool', toolName: 'qa_tool', input: { q: 'test' } },
      { type: 'tool-result', toolCallId: 'tool', toolName: 'qa_tool', output: { ok: true } },
      { type: 'text-delta', text: 'FINAL_TASK_RESPONSE' },
    ],
  };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <ConversationPresentationProvider principal="task-summary">
          <AgentActivityTimeline
            presentationKey="A:task"
            events={[]}
            snapshots={[]}
            messages={[message]}
            records={[
              {
                stepId: 'step',
                stepName: 'Execute',
                agentId: 'agent',
                agentName: 'QA',
                input: 'test',
                status: 'completed',
                startedAt: '2026-09-05T00:00:00Z',
                completedAt: '2026-09-05T00:00:08Z',
              },
            ]}
          />
        </ConversationPresentationProvider>,
      ),
    );
    expect(container.textContent).toContain('FINAL_TASK_RESPONSE');
    expect(container.textContent).toContain('Completed in 8.0s');
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Expand all')!.click());
    expect(container.textContent).toContain('Backend reasoning');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';

mock.module('@/client/lilka/service', () => ({
  trpc: { executionTraceRouter: { listExecutionRuns: { useQuery: () => ({ data: { runs: [] }, isLoading: false }) } }, useQueries: () => [] },
}));
mock.module('@/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskActivityTimeline', () => ({
  AgentActivityTimeline: () => null,
  mergeTraceDetails: () => ({ events: [], snapshots: [], responsePartBatches: [] }),
}));
it('focuses the activity overlay, closes only it with Escape and restores the trigger', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { ConversationActivity } = await import('@/client/lilka/features/conversation-debugger/ConversationActivity');
  let outerEscape = 0;
  function App() {
    const [open, setOpen] = useState(false);
    return (
      <div
        onKeyDown={(e) => {
          if (e.key === 'Escape') outerEscape++;
        }}
      >
        <button type="button" onClick={() => setOpen(true)}>
          Abrir atividade
        </button>
        {open && <ConversationActivity projectId="a" conversationId="conversation" overlay onClose={() => setOpen(false)} />}
      </div>
    );
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
  try {
    await act(async () => root.render(<App />));
    const trigger = container.querySelector('button')!;
    await act(async () => {
      trigger.focus();
      trigger.click();
    });
    await settle();
    const close = container.querySelector('button[aria-label="Fechar atividade"]')!;
    expect(document.activeElement).toBe(close);
    await act(async () => close.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await settle();
    expect(container.querySelector('[aria-label="Atividade da conversa"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(outerEscape).toBe(0);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

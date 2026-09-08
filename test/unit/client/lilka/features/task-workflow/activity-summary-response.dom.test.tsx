import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('keeps the final response outside collapsed groups and expands nested tool details', async () => {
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
  const click = (text: string) => act(async () => [...container.querySelectorAll('button')].find((e) => e.textContent === text)!.click());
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
    const visibleResponse = () => [...container.querySelectorAll('[aria-label="Resposta registrada"]')].find((e) => !e.closest('details'));
    expect(visibleResponse()?.textContent).toContain('FINAL_TASK_RESPONSE');
    expect(container.textContent).toContain('Concluído em 8.0s');
    await click('Expandir tudo');
    expect(container.querySelector('[aria-label="Ocultar detalhes da ferramenta qa_tool"]')).not.toBeNull();
    expect(container.textContent).toContain('Backend reasoning');
    await click('Recolher tudo');
    expect(visibleResponse()?.textContent).toContain('FINAL_TASK_RESPONSE');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

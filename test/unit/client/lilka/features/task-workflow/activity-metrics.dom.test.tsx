import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('keeps metrics beside their own task step and hidden by personal preference', async () => {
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
  const { ConversationPresentationProvider, useConversationPresentation } = await import('@/client/lilka/contexts/ConversationPresentationContext');
  const { AgentActivityTimeline } = await import('@/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskActivityTimeline');
  let preference: NonNullable<ReturnType<typeof useConversationPresentation>>;
  const records = ['first', 'second'].map((stepId) => ({
    stepId,
    stepName: stepId,
    agentId: 'agent',
    agentName: 'QA',
    input: 'safe',
    status: 'completed',
    startedAt: '2026-09-05T00:00:00Z',
    completedAt: '2026-09-05T00:00:08Z',
  }));
  const messages = records.map((record, index) => ({
    id: record.stepId,
    stepId: record.stepId,
    role: 'assistant',
    createdAt: '2026-09-05T00:00:07Z',
    output: `Response ${record.stepId}`,
    generationMetrics: { version: 1, source: 'lilka-observed-ai-stream', outputTokens: (index + 1) * 10, generationIntervalMs: 1000 },
  }));
  function Probe() {
    preference = useConversationPresentation()!;
    return <AgentActivityTimeline presentationKey="metrics-task" records={records} messages={messages} events={[]} snapshots={[]} />;
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <ConversationPresentationProvider principal="task-metrics">
          <Probe />
        </ConversationPresentationProvider>,
      ),
    );
    expect(container.querySelectorAll('[aria-label="Métricas de geração"]')).toHaveLength(0);
    await act(async () => preference!.setShowMetrics(true));
    const metrics = [...container.querySelectorAll('[aria-label="Métricas de geração"]')];
    expect(metrics).toHaveLength(2);
    expect(metrics[0].textContent).toContain('10 tokens/s');
    expect(metrics[0].parentElement?.textContent).toContain('Response first');
    expect(metrics[0].parentElement?.textContent).not.toContain('Response second');
    expect(metrics[1].textContent).toContain('20 tokens/s');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

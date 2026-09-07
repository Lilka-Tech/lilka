import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('keeps interruptions visible and remembers activity expansion across new events and reopen', async () => {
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
  let events = [
    { id: 'prepare', sequence: 1, type: 'model.request', occurredAt: new Date(), payload: {} },
    { id: 'failure', sequence: 2, type: 'generation.interrupted', occurredAt: new Date(), payload: { message: 'BACKEND_INTERRUPTED' } },
  ];
  const container = document.createElement('div');
  document.body.append(container);
  let root = createRoot(container);
  const render = () =>
    act(async () =>
      root.render(
        <ConversationPresentationProvider principal="activity">
          <AgentActivityTimeline presentationKey="A:chat:timeline" events={events} snapshots={[]} grouped={false} />
        </ConversationPresentationProvider>,
      ),
    );
  const rows = () => [...container.querySelectorAll('details')];
  const click = (text: string) => act(async () => [...container.querySelectorAll('button')].find((e) => e.textContent === text)!.click());
  try {
    await render();
    expect(rows()[0].open).toBe(false);
    expect(rows()[1].open).toBe(true);
    expect(container.textContent).toContain('BACKEND_INTERRUPTED');
    await click('Expandir tudo');
    expect(rows().every((e) => e.open)).toBe(true);
    events = [...events, { id: 'next', sequence: 3, type: 'system.info', occurredAt: new Date(), payload: {} }];
    await render();
    expect(rows()).toHaveLength(3);
    expect(rows()[0].open).toBe(true);
    await act(async () => root.unmount());
    root = createRoot(container);
    await render();
    expect(rows()[0].open).toBe(true);
    await click('Recolher tudo');
    expect(rows().every((e) => !e.open)).toBe(true);
    expect(container.textContent).toContain('BACKEND_INTERRUPTED');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

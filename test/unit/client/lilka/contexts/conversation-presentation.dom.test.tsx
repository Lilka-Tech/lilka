import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('isolates personal presentation and disclosure choices by account and persists them without execution calls', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    localStorage: window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { ConversationPresentationProvider, useConversationPresentation } = await import('@/client/lilka/contexts/ConversationPresentationContext');
  let value: NonNullable<ReturnType<typeof useConversationPresentation>>;
  function Probe() {
    value = useConversationPresentation()!;
    return <span>{value.mode}</span>;
  }
  const container = document.createElement('div');
  document.body.append(container);
  let root = createRoot(container);
  const render = (principal: string) =>
    act(async () =>
      root.render(
        <ConversationPresentationProvider principal={principal}>
          <Probe />
        </ConversationPresentationProvider>,
      ),
    );
  try {
    await render('A');
    expect(value!.mode).toBe('summary');
    expect(value!.showMetrics).toBe(false);
    await act(async () => {
      value!.setMode('detailed');
      value!.setShowMetrics(true);
      value!.setExpansions({ 'project-A:conversation-A:run-A:tool-1': true });
    });
    // Inline chat metrics stay hidden by default now that metrics live in Inspect
    expect(value!.showMetrics).toBe(false);
    await render('B');
    expect(value!.mode).toBe('summary');
    expect(value!.showMetrics).toBe(false);
    expect(value!.expansions).toEqual({});
    await act(async () => value!.setExpansions({ 'project-B:conversation-B:run-B': false }));
    await render('A');
    expect(value!.mode).toBe('detailed');
    expect(value!.showMetrics).toBe(false);
    expect(value!.expansions).toEqual({ 'project-A:conversation-A:run-A:tool-1': true });
    // Even stale localStorage with showMetrics: true must default to false
    window.localStorage.setItem(
      'lilka:conversation-presentation:A',
      JSON.stringify({ mode: 'detailed', showMetrics: true, expansions: { 'project-A:conversation-A:run-A:tool-1': true } }),
    );
    await act(async () => root.unmount());
    root = createRoot(container);
    await render('A');
    expect(value!.mode).toBe('detailed');
    expect(value!.showMetrics).toBe(false);
    expect(value!.expansions['project-A:conversation-A:run-A:tool-1']).toBe(true);
    await act(async () => value!.setExpansions(Object.fromEntries(Array.from({ length: 1001 }, (_, index) => [`long-run:tool:${index}`, true]))));
    await act(async () => root.unmount());
    root = createRoot(container);
    await render('A');
    expect(Object.keys(value!.expansions)).toHaveLength(1002);
    expect(value!.expansions['project-A:conversation-A:run-A:tool-1']).toBe(true);
    expect(value!.expansions['long-run:tool:0']).toBe(true);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

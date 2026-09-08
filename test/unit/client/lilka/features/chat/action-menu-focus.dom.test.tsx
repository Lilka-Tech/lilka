import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('keeps the selected menu action focused when scrolling or resizing repositions the panel', async () => {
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
  const { ActionMenu } = await import('@/client/lilka/features/chat/components/ActionMenu/ActionMenu');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
  try {
    await act(async () =>
      root.render(
        <ActionMenu
          items={[
            { action: 'edit', label: 'Edit' },
            { action: 'export', label: 'Export' },
          ]}
          onAction={() => {}}
          trigger={(open, toggle) => (
            <button type="button" onClick={toggle}>
              Open
            </button>
          )}
        />,
      ),
    );
    const trigger = container.querySelector('button')!;
    await act(async () => {
      trigger.focus();
      trigger.click();
    });
    await settle();
    const actions = [...document.querySelectorAll('[role="menuitem"]')] as HTMLButtonElement[];
    expect(document.activeElement).toBe(actions[0]);
    actions[1].focus();
    await act(async () => window.dispatchEvent(new window.Event('resize')));
    await settle();
    expect(document.activeElement).toBe(actions[1]);
    await act(async () => window.dispatchEvent(new window.Event('scroll')));
    await settle();
    expect(document.activeElement).toBe(actions[1]);
    await act(async () => actions[1].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await settle();
    expect(document.activeElement).toBe(trigger);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

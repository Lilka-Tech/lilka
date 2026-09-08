import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';

mock.module('@/client/lilka/service', () => ({ trpc: { filesystemRouter: { listDirectory: { useQuery: () => ({ data: [], isLoading: false }) } } } }));
it('Escape closes only the folder picker and preserves the project draft', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = require('react-dom/client');
  const { NewProjectDialog } = require('@/client/lilka/features/projects/components/NewProjectDialog');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const close = mock();
  function Probe() {
    const [open, setOpen] = useState(true);
    return open ? (
      <NewProjectDialog
        onClose={() => {
          close();
          setOpen(false);
        }}
        onSubmit={() => {}}
      />
    ) : null;
  }
  try {
    await act(async () => root.render(<Probe />));
    const name = container.querySelector('input') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')!.set!.call(name, 'Rascunho preservado');
      name.dispatchEvent(new browser.Event('input', { bubbles: true }) as unknown as Event);
    });
    await act(async () => (container.querySelector('button[aria-label="Escolher pasta"]') as HTMLButtonElement).click());
    expect(container.querySelectorAll('[role="dialog"]')).toHaveLength(2);
    await act(async () =>
      container
        .querySelector('section[role="dialog"]')!
        .dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }) as unknown as Event),
    );
    expect(close).not.toHaveBeenCalled();
    expect(container.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(name.value).toBe('Rascunho preservado');
    await act(async () => name.dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }) as unknown as Event));
    expect(close).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
    container.remove();
  }
});

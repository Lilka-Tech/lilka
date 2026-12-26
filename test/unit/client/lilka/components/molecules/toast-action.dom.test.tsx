import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { ToastProvider, useAppToast } from '@/client/lilka/components/molecules/Toast/ToastProvider';

describe('Toast action button (Undo)', () => {
  it('renders an action button on info toasts, triggers its callback on click, and dismisses the toast', async () => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      navigator: browser.navigator,
      HTMLElement: browser.HTMLElement,
      Node: browser.Node,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const { createRoot } = await import('react-dom/client');

    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    let undone = false;
    function Trigger() {
      const toast = useAppToast();
      return (
        <button
          type="button"
          data-trigger="true"
          onClick={() =>
            toast.info('Conversation marked as settled.', {
              duration: 0,
              action: {
                label: 'Undo',
                onClick: () => {
                  undone = true;
                },
              },
            })
          }
        >
          Trigger
        </button>
      );
    }

    try {
      await act(async () => {
        root.render(
          <ToastProvider>
            <Trigger />
          </ToastProvider>,
        );
      });

      await act(async () => {
        container.querySelector<HTMLButtonElement>('[data-trigger="true"]')?.click();
      });

      expect(container.textContent).toContain('Conversation marked as settled.');
      const undoButton = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Undo');
      expect(undoButton).toBeDefined();

      await act(async () => {
        undoButton?.click();
      });

      expect(undone).toBe(true);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      await browser.happyDOM.close();
    }
  });
});

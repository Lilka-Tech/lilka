import { afterEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Contract for the single Dialog primitive:
// - closed dialogs render no content;
// - open dialogs are modal, named by their title and described by their
//   description (or an explicit describedById);
// - Escape (cancel) and the close button dismiss, but never while pending;
// - unmounting an open dialog returns focus to the opener.

function installEnv() {
  const window = new Window();
  Object.assign(globalThis, { window, document: window.document, navigator: window.navigator, IS_REACT_ACT_ENVIRONMENT: true });
  const proto = window.HTMLDialogElement?.prototype as unknown as {
    showModal?: () => void;
    close?: () => void;
  };
  if (proto) {
    proto.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    proto.close = function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
  }
  return window;
}

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

async function renderDialog(props: Record<string, unknown>) {
  const { createRoot } = await import('react-dom/client');
  const { Dialog } = await import('@/client/lilka/components/ui/dialog');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<Dialog open={false} onClose={() => {}} {...(props as Parameters<typeof Dialog>[0])} />));
  cleanup = () => {
    act(() => root.unmount());
    container.remove();
  };
  return {
    container,
    rerender: async (next: Record<string, unknown>) =>
      act(async () => root.render(<Dialog open={false} onClose={() => {}} {...(next as Parameters<typeof Dialog>[0])} />)),
  };
}

it('renders no content while closed', async () => {
  installEnv();
  const { container } = await renderDialog({ open: false, title: 'Hidden' });
  expect(container.querySelector('dialog')).not.toBeNull();
  expect(container.querySelector('dialog')?.textContent).toBe('');
});

it('wires the accessible name and description from title/description', async () => {
  installEnv();
  const { container } = await renderDialog({ open: true, title: 'Rename', description: 'Pick a shorter title', children: 'body' });
  const dialog = container.querySelector('dialog')!;
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  expect(dialog.getAttribute('role')).toBe('dialog');
  const labelId = dialog.getAttribute('aria-labelledby')!;
  const descId = dialog.getAttribute('aria-describedby')!;
  expect(document.getElementById(labelId)?.textContent).toBe('Rename');
  expect(document.getElementById(descId)?.textContent).toBe('Pick a shorter title');
  expect(dialog.textContent).toContain('body');
});

it('honors an explicit describedById for body-level descriptions', async () => {
  installEnv();
  const { container } = await renderDialog({
    open: true,
    title: 'Delete item',
    describedById: 'confirm-message',
    children: <p id="confirm-message">This cannot be undone.</p>,
  });
  expect(container.querySelector('dialog')!.getAttribute('aria-describedby')).toBe('confirm-message');
});

it('dismisses on Escape and on the close button, but not while pending', async () => {
  const window = installEnv();
  const onClose = mock(() => {});
  const { container, rerender } = await renderDialog({ open: true, title: 'Pending', onClose, pending: true });
  const dialog = container.querySelector('dialog')!;
  await act(async () => {
    dialog.dispatchEvent(new window.Event('cancel', { cancelable: true }));
  });
  expect(onClose).toHaveBeenCalledTimes(0);
  await rerender({ open: true, title: 'Pending', onClose, pending: false });
  await act(async () => {
    dialog.dispatchEvent(new window.Event('cancel', { cancelable: true }));
  });
  expect(onClose).toHaveBeenCalledTimes(1);
  await act(async () => {
    container.querySelector<HTMLButtonElement>('button[aria-label]')!.click();
  });
  expect(onClose).toHaveBeenCalledTimes(2);
});

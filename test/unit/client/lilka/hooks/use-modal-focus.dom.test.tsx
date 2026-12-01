import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useModalFocus } from '@/client/lilka/hooks/useModalFocus';

it('contains focus, closes only the top modal from a focused input, and restores both openers', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    requestAnimationFrame: (fn: () => void) => setTimeout(fn, 0),
    cancelAnimationFrame: clearTimeout,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  browser.HTMLElement.prototype.getClientRects = () => [{ width: 30, height: 20 }] as any;
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  function Modal({ close, nested = false }: { close: () => void; nested?: boolean }) {
    const ref = useModalFocus(true, close);
    const [child, setChild] = useState(false);
    return (
      <div ref={ref} role="dialog" tabIndex={-1}>
        <input autoFocus aria-label={nested ? 'nested input' : 'input'} />
        <button type="button" onClick={() => setChild(true)}>
          Nested
        </button>
        {child && <Modal nested close={() => setChild(false)} />}
      </div>
    );
  }
  function Surface() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" id="open" onClick={() => setOpen(true)}>
          Open
        </button>
        {open && <Modal close={() => setOpen(false)} />}
      </>
    );
  }
  try {
    await act(async () => root.render(<Surface />));
    const opener = document.getElementById('open')!;
    await act(async () => {
      opener.focus();
      opener.click();
    });
    const dialog = container.querySelector('[role="dialog"]')!;
    const first = dialog.querySelector('input')!;
    const last = dialog.querySelector('button')!;
    last.focus();
    await act(async () => last.dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(first);
    await act(async () => {
      last.focus();
      last.click();
    });
    expect(container.querySelectorAll('[role="dialog"]').length).toBe(2);
    await act(async () =>
      container
        .querySelector('input[aria-label="nested input"]')!
        .dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })),
    );
    expect(container.querySelectorAll('[role="dialog"]').length).toBe(1);
    expect(document.activeElement).toBe(last);
    await act(async () => first.dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('returns to the logical menu trigger when the selected menu item unmounts', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    requestAnimationFrame: (fn: () => void) => setTimeout(fn, 0),
    cancelAnimationFrame: clearTimeout,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  browser.HTMLElement.prototype.getClientRects = () => [{ width: 30, height: 20 }] as any;
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  function Modal({ close }: { close: () => void }) {
    const ref = useModalFocus(true, close);
    return (
      <div ref={ref} role="dialog" tabIndex={-1}>
        <input autoFocus />
      </div>
    );
  }
  function Surface() {
    const [menu, setMenu] = useState(true);
    const [modal, setModal] = useState(false);
    return (
      <>
        <button type="button" aria-haspopup="menu" aria-label="Recordings">
          Recordings
        </button>
        {menu && (
          <div role="menu" aria-label="Recordings">
            <button
              type="button"
              id="menu-item"
              onClick={() => {
                setMenu(false);
                setModal(true);
              }}
            >
              New recording
            </button>
          </div>
        )}
        {modal && <Modal close={() => setModal(false)} />}
      </>
    );
  }
  try {
    await act(async () => root.render(<Surface />));
    await act(async () => {
      const item = document.getElementById('menu-item')!;
      item.focus();
      item.click();
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    await act(async () =>
      container.querySelector('input')!.dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })),
    );
    expect(document.activeElement).toBe(container.querySelector('[aria-haspopup="menu"]'));
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

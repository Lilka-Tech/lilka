import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  __resetPinnedCommentStore,
  MessageSelectionLayer,
  messageCommentPath,
} from '@/client/lilka/features/chat/components/MessagesList/MessageSelectionLayer';

let root: Root;
let container: HTMLDivElement;

const source = 'The quick brown fox jumps over the lazy dog.';

function setupDom() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    HTMLTextAreaElement: browser.HTMLTextAreaElement,
    HTMLButtonElement: browser.HTMLButtonElement,
    Node: browser.Node,
    NodeFilter: browser.NodeFilter,
    Event: browser.Event,
    MouseEvent: browser.MouseEvent,
    KeyboardEvent: browser.KeyboardEvent,
    PointerEvent: browser.MouseEvent,
    CustomEvent: browser.CustomEvent,
    navigator: browser.navigator,
    getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: (id: number) => clearTimeout(id),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  if (!globalThis.crypto?.randomUUID) {
    Object.assign(globalThis, { crypto: { randomUUID: () => `id-${Math.random().toString(16).slice(2)}` } });
  }
}

function selectRange(startOffset: number, endOffset: number) {
  const textNode = container.querySelector('[data-message-selection-root] p')?.firstChild;
  const range = document.createRange();
  range.setStart(textNode!, startOffset);
  range.setEnd(textNode!, endOffset);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
}

describe('MessageSelectionLayer', () => {
  beforeEach(() => {
    setupDom();
    __resetPinnedCommentStore();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const render = () =>
    act(async () =>
      root.render(
        <MessageSelectionLayer source={source} conversationId="conv-1" messageId="msg-1">
          <p>{source}</p>
        </MessageSelectionLayer>,
      ),
    );

  it('builds a stable synthetic file path per message', () => {
    expect(messageCommentPath('conv-1', 'msg-1')).toBe('message:conv-1:msg-1');
  });

  it('emits an add-review event with the selected passage and highlights it', async () => {
    const added: Array<{ id: string; filePath: string; content: string; comment: string }> = [];
    window.addEventListener('lilka:work:add-review-to-chat', (event) => {
      added.push((event as CustomEvent<{ id: string; filePath: string; content: string; comment: string }>).detail);
    });
    await render();

    // Select "quick" (offsets 4..9) and open the composer by typing.
    selectRange(4, 9);
    const rootEl = container.querySelector<HTMLElement>('[data-message-selection-root]');
    await act(async () => rootEl?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'N', bubbles: true })));

    const textarea = document.querySelector<HTMLTextAreaElement>('textarea');
    expect(textarea).not.toBeNull();
    expect(textarea?.value).toBe('N');
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setValue?.call(textarea, 'Explique este termo.');
      textarea?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const addButton = document.querySelector<HTMLButtonElement>('[aria-label="Add to chat"]');
    await act(async () => addButton?.click());

    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      filePath: 'message:conv-1:msg-1',
      content: 'quick',
      comment: 'Explique este termo.',
    });
    // The commented passage is highlighted with a clickable marker.
    expect(container.querySelector('[data-message-comment-highlight]')?.textContent).toBe('quick');
    expect(container.querySelector('[data-message-comment-marker]')).not.toBeNull();
  });

  it('lets the user edit and delete a pinned message comment', async () => {
    const updates: Array<{ id: string; comment: string }> = [];
    const removes: Array<{ id: string }> = [];
    window.addEventListener('lilka:work:update-review-to-chat', (event) => {
      const d = (event as CustomEvent<{ id: string; comment: string }>).detail;
      updates.push({ id: d.id, comment: d.comment });
    });
    window.addEventListener('lilka:work:remove-review-from-chat', (event) => {
      removes.push((event as CustomEvent<{ id: string }>).detail);
    });
    await render();

    selectRange(4, 9);
    const rootEl = container.querySelector<HTMLElement>('[data-message-selection-root]');
    await act(async () => rootEl?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'X', bubbles: true })));
    await act(async () => {
      const textarea = document.querySelector<HTMLTextAreaElement>('textarea');
      const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setValue?.call(textarea, 'Primeiro');
      textarea?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Add to chat"]')?.click());

    // Reopen via the marker and edit.
    const marker = container.querySelector<HTMLButtonElement>('[data-message-comment-marker]');
    expect(marker).not.toBeNull();
    await act(async () => marker?.click());
    const editArea = document.querySelector<HTMLTextAreaElement>('textarea');
    expect(editArea?.value).toBe('Primeiro');
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setValue?.call(editArea, 'Atualizado');
      editArea?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Save"]')?.click());
    expect(updates).toHaveLength(1);
    expect(updates[0]?.comment).toBe('Atualizado');

    // Reopen and delete.
    await act(async () => container.querySelector<HTMLButtonElement>('[data-message-comment-marker]')?.click());
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Delete"]')?.click());
    expect(removes).toHaveLength(1);
    expect(container.querySelector('[data-message-comment-highlight]')).toBeNull();
    expect(container.querySelector('[data-message-comment-marker]')).toBeNull();
  });

  it('highlights a selection that spans multiple text nodes (cross-element)', async () => {
    const md = 'alpha bravo charlie';
    await act(async () =>
      root.render(
        <MessageSelectionLayer source={md} conversationId="conv-x" messageId="msg-x">
          <p>
            alpha <strong>bravo</strong> charlie
          </p>
        </MessageSelectionLayer>,
      ),
    );
    // Select from inside "alpha " (offset 2) through inside " charlie" (offset 4),
    // crossing the nested <strong>bravo</strong> — three text nodes total.
    const p = container.querySelector('[data-message-selection-root] p');
    const first = p?.childNodes[0];
    const last = p?.childNodes[2];
    const range = document.createRange();
    range.setStart(first!, 2);
    range.setEnd(last!, 4);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    const rootEl = container.querySelector<HTMLElement>('[data-message-selection-root]');
    await act(async () => rootEl?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'M', bubbles: true })));
    await act(async () => {
      const textarea = document.querySelector<HTMLTextAreaElement>('textarea');
      const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setValue?.call(textarea, 'Sobre a frase.');
      textarea?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Add to chat"]')?.click());

    const marks = container.querySelectorAll('[data-message-comment-highlight]');
    expect(marks.length).toBeGreaterThanOrEqual(2);
    expect([...marks].map((m) => m.textContent).join('')).toContain('bravo');
    expect(container.querySelectorAll('[data-message-comment-marker]').length).toBe(1);
  });

  it('re-hydrates the persistent highlight after the layer remounts', async () => {
    await render();

    // Pin a comment on "quick".
    selectRange(4, 9);
    const rootEl = container.querySelector<HTMLElement>('[data-message-selection-root]');
    await act(async () => rootEl?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'C', bubbles: true })));
    await act(async () => {
      const textarea = document.querySelector<HTMLTextAreaElement>('textarea');
      const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setValue?.call(textarea, 'Persistente');
      textarea?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Add to chat"]')?.click());
    expect(container.querySelector('[data-message-comment-highlight]')?.textContent).toBe('quick');

    // Unmount and re-render the same message: the highlight must reappear from the
    // session store (not vanish, and not duplicate).
    await act(async () => root.unmount());
    root = createRoot(container);
    await render();

    const highlights = container.querySelectorAll('[data-message-comment-highlight]');
    expect(highlights.length).toBe(1);
    expect(highlights[0]?.textContent).toBe('quick');
    expect(container.querySelectorAll('[data-message-comment-marker]').length).toBe(1);
  });
});

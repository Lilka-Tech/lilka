import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  __resetPinnedCommentStore,
  MessageSelectableSegment,
  MessageSelectionLayer,
  messageCommentPath,
} from '@/client/lilka/features/chat/components/MessagesList/MessageSelectionLayer';
import {
  publishSideChatTargets,
  registerSideChatCreateHandler,
  registerSideChatOpenTabHandler,
  registerSideChatPanelActivator,
} from '@/client/lilka/features/chat/sideChatTargets';

let root: Root;
let container: HTMLDivElement;

const source = 'The quick brown fox jumps over the lazy dog.';

function setupDom() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    Element: browser.Element,
    HTMLElement: browser.HTMLElement,
    HTMLTextAreaElement: browser.HTMLTextAreaElement,
    HTMLSelectElement: browser.HTMLSelectElement,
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
        <MessageSelectionLayer conversationId="conv-1" parentConversationId="conv-1" messageId="msg-1">
          <MessageSelectableSegment source={source}>
            <p>{source}</p>
          </MessageSelectableSegment>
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
    expect(container.querySelector('[data-message-active-selection]')?.textContent).toBe('quick');
    expect(container.querySelectorAll('[data-message-selection-stick]').length).toBe(2);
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
        <MessageSelectionLayer conversationId="conv-x" parentConversationId="conv-x" messageId="msg-x">
          <MessageSelectableSegment source={md}>
            <p>
              alpha <strong>bravo</strong> charlie
            </p>
          </MessageSelectableSegment>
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

  it('captures plain multi-line reasoning text', async () => {
    const reasoning = 'line one\nline two\nline three';
    await act(async () =>
      root.render(
        <MessageSelectionLayer conversationId="conv-r" parentConversationId="conv-r" messageId="msg-r">
          <MessageSelectableSegment source={reasoning} segmentKey="reasoning:0">
            <div style={{ whiteSpace: 'pre-wrap' }}>{reasoning}</div>
          </MessageSelectableSegment>
        </MessageSelectionLayer>,
      ),
    );

    const textNode = container.querySelector('[data-message-selection-segment="reasoning:0"] div')?.firstChild;
    const range = document.createRange();
    range.setStart(textNode!, 9);
    range.setEnd(textNode!, 16);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    await act(async () => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));

    expect(container.querySelector('[data-message-active-selection]')?.textContent).toBe('line tw');
    expect(container.querySelectorAll('[data-message-selection-stick]').length).toBe(2);
  });

  it('clears active selection when clicking outside the layer', async () => {
    await render();
    selectRange(4, 9);
    await act(async () => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    expect(container.querySelector('[data-message-active-selection]')).not.toBeNull();

    const outside = document.createElement('button');
    outside.textContent = 'outside';
    document.body.appendChild(outside);
    await act(async () => outside.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })));
    expect(container.querySelector('[data-message-active-selection]')).toBeNull();
    expect(container.querySelectorAll('[data-message-selection-stick]').length).toBe(0);
    outside.remove();
  });

  it('opens the composer on the first click of the "+" button even when the click lands on its SVG glyph', async () => {
    await render();
    selectRange(4, 9);
    await act(async () => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    expect(container.querySelector('[data-message-active-selection]')).not.toBeNull();

    const addButton = document.querySelector<HTMLElement>('[data-diff-selection-ui="add"]');
    expect(addButton).not.toBeNull();
    // The button wraps an <svg> icon; a real click frequently lands on the glyph,
    // whose event target is an SVGElement (not an HTMLElement). The outside-pointer
    // guard must still recognize this as inside the selection UI and NOT clear the
    // selection, so the very first click opens the composer.
    const glyph = addButton?.querySelector('svg') ?? addButton;
    await act(async () => glyph?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })));
    // Selection survives the pointerdown on the glyph.
    expect(container.querySelector('[data-message-active-selection]')).not.toBeNull();
    // A single click then opens the composer.
    await act(async () => addButton?.click());
    expect(document.querySelector('textarea')).not.toBeNull();
  });

  it('keeps resize sticks mounted while dragging', async () => {
    await render();
    selectRange(4, 9);
    await act(async () => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    const endStick = container.querySelector('[data-selection-anchor="end"]') as HTMLElement;
    expect(endStick).not.toBeNull();

    await act(async () => {
      endStick.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100 }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 220, clientY: 100 }));
    });
    expect(container.querySelectorAll('[data-message-selection-stick]').length).toBe(2);
    expect(container.querySelector('[data-message-active-selection]')).not.toBeNull();

    await act(async () => window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    expect(container.querySelectorAll('[data-message-selection-stick]').length).toBe(2);
  });

  it('captures tool payload text when a floating label is present', async () => {
    const payload = '{\n  "path": "README.md"\n}';
    await act(async () =>
      root.render(
        <MessageSelectionLayer conversationId="conv-tool" parentConversationId="conv-tool" messageId="msg-tool">
          <MessageSelectableSegment source={payload} segmentKey="tool:1:input">
            <div style={{ position: 'relative' }}>
              <span data-message-selection-chrome aria-hidden="true">
                Input
              </span>
              <pre>{payload}</pre>
            </div>
          </MessageSelectableSegment>
        </MessageSelectionLayer>,
      ),
    );

    const textNode = container.querySelector('pre')?.firstChild;
    const range = document.createRange();
    range.setStart(textNode!, 5);
    range.setEnd(textNode!, 9);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    await act(async () => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));

    expect(container.querySelector('[data-message-active-selection]')?.textContent).toBe('path');
    expect(container.querySelectorAll('[data-message-selection-stick]').length).toBe(2);
  });

  it('captures a selection that spans reasoning and response segments', async () => {
    await act(async () =>
      root.render(
        <MessageSelectionLayer conversationId="conv-span" parentConversationId="conv-span" messageId="msg-span">
          <MessageSelectableSegment source="THINKING" segmentKey="reasoning:0">
            <div>THINKING</div>
          </MessageSelectableSegment>
          <MessageSelectableSegment source="FINAL ANSWER" segmentKey="text:1">
            <p>FINAL ANSWER</p>
          </MessageSelectableSegment>
        </MessageSelectionLayer>,
      ),
    );

    const thinkingNode = container.querySelector('[data-message-selection-segment="reasoning:0"] div')?.firstChild;
    const answerNode = container.querySelector('[data-message-selection-segment="text:1"] p')?.firstChild;
    const range = document.createRange();
    range.setStart(thinkingNode!, 2);
    range.setEnd(answerNode!, 5);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    await act(async () => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));

    expect(container.textContent).toContain('INKING');
    expect(container.textContent).toContain('FINAL');
    expect(container.querySelectorAll('[data-message-active-selection]').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelectorAll('[data-message-selection-stick]').length).toBe(2);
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

  it('renders a legible "Comment" floating pill and submits full text for multi-segment selections', async () => {
    const added: Array<{ content: string; comment: string }> = [];
    const onAdd = (event: Event) => {
      added.push((event as CustomEvent<{ content: string; comment: string }>).detail);
    };
    window.addEventListener('lilka:work:add-review-to-chat', onAdd);
    try {
      await act(async () =>
        root.render(
          <MessageSelectionLayer conversationId="conv-multi" parentConversationId="conv-multi" messageId="msg-multi">
            <MessageSelectableSegment source="THINKING" segmentKey="reasoning:0">
              <div>THINKING</div>
            </MessageSelectableSegment>
            <MessageSelectableSegment source="FINAL ANSWER" segmentKey="text:1">
              <p>FINAL ANSWER</p>
            </MessageSelectableSegment>
          </MessageSelectionLayer>,
        ),
      );

      const thinkingNode = container.querySelector('[data-message-selection-segment="reasoning:0"] div')?.firstChild;
      const answerNode = container.querySelector('[data-message-selection-segment="text:1"] p')?.firstChild;
      const range = document.createRange();
      range.setStart(thinkingNode!, 2);
      range.setEnd(answerNode!, 5);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      await act(async () => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));

      const pill = document.querySelector<HTMLButtonElement>('[data-diff-selection-ui="add"]');
      expect(pill).not.toBeNull();
      expect(pill?.textContent).toContain('Comment');

      await act(async () => pill?.click());
      const textarea = document.querySelector<HTMLTextAreaElement>('textarea');
      expect(textarea).not.toBeNull();
      await act(async () => {
        const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        setValue?.call(textarea, 'Cross-segment note');
        textarea?.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Add to chat"]')?.click());

      expect(added).toHaveLength(1);
      expect(added[0]?.content).toBe('INKING\nFINAL');
      expect(added[0]?.comment).toBe('Cross-segment note');
    } finally {
      window.removeEventListener('lilka:work:add-review-to-chat', onAdd);
    }
  });

  it('captures ELEMENT_NODE endpoints, HTML entities (&gt;, &lt;), and Streamdown code blocks with chrome', async () => {
    const md = 'Compare `a &gt; b &lt; c`\n\n```typescript\nconst answer = 42;\n```\n\nDone **well**.';
    const added: Array<{ content: string }> = [];
    const onAdd = (event: Event) => {
      added.push((event as CustomEvent<{ content: string }>).detail);
    };
    window.addEventListener('lilka:work:add-review-to-chat', onAdd);
    try {
      await act(async () =>
        root.render(
          <MessageSelectionLayer conversationId="conv-sd" parentConversationId="conv-sd" messageId="msg-sd">
            <MessageSelectableSegment source={md} segmentKey="text:0">
              <div>
                <p>
                  Compare <code>{'a > b < c'}</code>
                </p>
                <div data-streamdown="code-block">
                  <div data-streamdown="code-block-header">
                    <span>typescript</span>
                    <div data-streamdown="code-block-actions">
                      <button type="button">Copy</button>
                    </div>
                  </div>
                  <div data-streamdown="code-block-body">
                    <pre>
                      <code>const answer = 42;</code>
                    </pre>
                  </div>
                </div>
                <p className="tail">
                  Done <strong>well</strong>.
                </p>
              </div>
            </MessageSelectableSegment>
          </MessageSelectionLayer>,
        ),
      );

      // Select "well" using ELEMENT_NODE endpoints on the trailing <p> after entities + Streamdown code block.
      const tail = container.querySelector('p.tail')!;
      const range = document.createRange();
      range.setStart(tail, 1);
      range.setEnd(tail, 2);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      await act(async () => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));

      const pill = document.querySelector<HTMLButtonElement>('[data-diff-selection-ui="add"]');
      expect(pill).not.toBeNull();
      await act(async () => pill?.click());
      const textarea = document.querySelector<HTMLTextAreaElement>('textarea');
      expect(textarea).not.toBeNull();
      await act(async () => {
        const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        setValue?.call(textarea, 'Looks good');
        textarea?.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Add to chat"]')?.click());

      expect(added).toHaveLength(1);
      expect(added[0]?.content).toBe('well');
    } finally {
      window.removeEventListener('lilka:work:add-review-to-chat', onAdd);
    }
  });

  it('hides side-chat target picker when no side-chat host is mounted (Home), and remembers chosen target when host is present', async () => {
    registerSideChatPanelActivator(null);
    registerSideChatCreateHandler(null);
    registerSideChatOpenTabHandler(null);
    publishSideChatTargets(null, []);

    await render();
    selectRange(4, 9);
    await act(async () => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    await act(async () => document.querySelector<HTMLButtonElement>('[data-diff-selection-ui="add"]')?.click());
    // No side-chat host -> no target <select> shown.
    expect(document.querySelector('[data-diff-selection-ui="comment"] select')).toBeNull();
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));

    // Now mount a side-chat host with an existing side chat.
    const unregisterActivator = registerSideChatPanelActivator(() => {});
    const unregisterCreate = registerSideChatCreateHandler(async () => 'created-side', 'conv-1');
    const unregisterOpen = registerSideChatOpenTabHandler(async () => {}, 'conv-1');
    publishSideChatTargets('conv-1', [{ id: 'side-1', title: 'Side A' }], { visible: false });

    try {
      selectRange(4, 9);
      await act(async () => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
      await act(async () => document.querySelector<HTMLButtonElement>('[data-diff-selection-ui="add"]')?.click());

      const select = document.querySelector<HTMLSelectElement>('[data-diff-selection-ui="comment"] select');
      expect(select).not.toBeNull();
      expect([...(select?.options ?? [])].map((option) => option.value)).toEqual(['main', 'side-1', 'new']);

      // Submit to side-1, then reopen marker and verify side-1 is remembered.
      await act(async () => {
        if (!select) return;
        select.value = 'side-1';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      const textarea = document.querySelector<HTMLTextAreaElement>('textarea');
      await act(async () => {
        const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        setValue?.call(textarea, 'Note for Side A');
        textarea?.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Add to chat"]')?.click());
      for (let i = 0; i < 6; i += 1) {
        await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      }

      const marker = container.querySelector<HTMLButtonElement>('[data-message-comment-marker]');
      expect(marker).not.toBeNull();
      await act(async () => marker?.click());
      const reopenedSelect = document.querySelector<HTMLSelectElement>('[data-diff-selection-ui="comment"] select');
      expect(reopenedSelect?.value).toBe('side-1');
    } finally {
      await act(async () => {
        unregisterActivator?.();
        unregisterCreate();
        unregisterOpen();
        publishSideChatTargets(null, []);
      });
    }
  });
});

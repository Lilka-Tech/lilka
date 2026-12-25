import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ChangesPanel, limitDiffHunks } from '@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel';
import { highlightDiffLines } from '@/client/lilka/features/chat/components/ChangesPanel/diffSyntaxHighlight';
import {
  buildComposerSubmission,
  type ChatComposerAttachment,
  type ReviewCommentAttachment,
  ReviewCommentAttachmentCard,
} from '@/client/lilka/features/chat/components/ChatComposer/ChatComposer';
import { publishSideChatTargets, registerSideChatCreateHandler, registerSideChatOpenTabHandler } from '@/client/lilka/features/chat/sideChatTargets';

let root: Root;
let container: HTMLDivElement;

class SyntaxWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  postMessage({ id, lines, filePath }: { id: number; lines: Parameters<typeof highlightDiffLines>[0]; filePath: string }) {
    queueMicrotask(() => this.onmessage?.({ data: { id, tokens: highlightDiffLines(lines, filePath) } }));
  }
  terminate() {}
}

mock.module('@/client/lilka/features/chat/components/ChangesPanel/diffSyntaxHighlight.worker?worker', () => ({ default: SyntaxWorker }));

// Resolve offsets through token spans, as a native selection does in highlighted code.
function contentPoint(row: HTMLElement | null, offset: number): [Node, number] {
  const content = row?.querySelector('[data-selection-line]');
  if (!content) throw new Error('Missing diff content');
  const walker = document.createTreeWalker(content, 4);
  let remaining = offset;
  let node = walker.nextNode();
  while (node) {
    const length = node.textContent?.length ?? 0;
    if (remaining <= length) return [node, remaining];
    remaining -= length;
    node = walker.nextNode();
  }
  throw new Error('Offset outside diff content');
}

const review: ReviewCommentAttachment = {
  kind: 'review-comment',
  id: 'review-1',
  filePath: 'src/example.ts',
  line: 12,
  selectedText: 'const answer = 42',
  comment: 'Extraia isso para uma constante compartilhada.',
};

describe('Changes review flow', () => {
  beforeEach(() => {
    expect(highlightDiffLines([{ type: '+', content: 'const n = 1', newLineNumber: 1 }], 'test.ts')[0].length).toBeGreaterThan(0);
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      Element: browser.Element,
      HTMLElement: browser.HTMLElement,
      HTMLTextAreaElement: browser.HTMLTextAreaElement,
      HTMLSelectElement: browser.HTMLSelectElement,
      Node: browser.Node,
      Event: browser.Event,
      MouseEvent: browser.MouseEvent,
      KeyboardEvent: browser.KeyboardEvent,
      CustomEvent: browser.CustomEvent,
      navigator: browser.navigator,
      getComputedStyle: browser.getComputedStyle.bind(browser),
      requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(Date.now()), 0),
      cancelAnimationFrame: (id: number) => clearTimeout(id),
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('opens the floating comment editor when the user starts typing on a selection', async () => {
    const onSendLineComment = mock(() => undefined);
    await act(async () =>
      root.render(
        <ChangesPanel
          changes={[
            {
              path: 'src/example.ts',
              status: 'modified',
              hunks: [
                {
                  oldStart: 12,
                  oldCount: 1,
                  newStart: 12,
                  newCount: 1,
                  lines: [{ type: '+', content: 'const answer = 42', newLineNumber: 12 }],
                },
              ],
            },
          ]}
          isLoading={false}
          error={null}
          onSendLineComment={onSendLineComment}
        />,
      ),
    );

    expect(document.querySelector('textarea')).toBeNull();

    const row = container.querySelector<HTMLElement>('.lk-diff-line-row');

    expect(row).toBeTruthy();
    const range = document.createRange();
    range.setStart(...contentPoint(row, 6));
    range.setEnd(...contentPoint(row, 12));
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    await act(async () => row?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));

    expect(document.querySelector('textarea')).toBeNull();
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'U', bubbles: true })));

    const textarea = document.querySelector<HTMLTextAreaElement>('textarea');
    expect(textarea).not.toBeNull();
    expect(textarea?.value).toBe('U');
    expect(container.textContent).toContain('answer');
    const popover = document.querySelector<HTMLElement>('[data-diff-selection-ui="comment"]');
    expect(popover?.style.position).toBe('fixed');
    await act(async () => {
      if (!textarea) return;
      const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setValue?.call(textarea, 'Use um nome mais descritivo.');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const addButton = [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.getAttribute('aria-label') === 'Add to chat');
    await act(async () => addButton?.click());

    expect(onSendLineComment).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: 'src/example.ts',
        line: 12,
        content: 'answer',
        comment: 'Use um nome mais descritivo.',
        id: expect.any(String),
      }),
    );
    expect(container.querySelector('[data-diff-selection-ui="marker"]')).not.toBeNull();
    expect(container.querySelector('[data-diff-selection-ui="stick"]')).toBeNull();
  });

  it('offers side-chat targets in the diff comment popover and routes to a side chat', async () => {
    const parentConversationId = 'parent-conv-1';
    const sideChatId = 'side-chat-1';
    // The SideChatsPanel publishes its open tabs; the diff popover consumes them.
    publishSideChatTargets(parentConversationId, [{ id: sideChatId, title: 'Lateral A' }]);
    registerSideChatCreateHandler(async () => null);
    registerSideChatOpenTabHandler(async () => {});
    const onSendLineComment = mock(() => undefined);
    const addEvents: Array<{ targetConversationId?: string; comment?: string }> = [];
    const onAdd = (event: Event) => {
      addEvents.push((event as CustomEvent<{ targetConversationId?: string; comment?: string }>).detail);
    };
    window.addEventListener('lilka:work:add-review-to-chat', onAdd);

    try {
      await act(async () =>
        root.render(
          <ChangesPanel
            changes={[
              {
                path: 'src/example.ts',
                status: 'modified',
                hunks: [
                  {
                    oldStart: 12,
                    oldCount: 1,
                    newStart: 12,
                    newCount: 1,
                    lines: [{ type: '+', content: 'const answer = 42', newLineNumber: 12 }],
                  },
                ],
              },
            ]}
            isLoading={false}
            error={null}
            parentConversationId={parentConversationId}
            onSendLineComment={onSendLineComment}
          />,
        ),
      );

      const row = container.querySelector<HTMLElement>('.lk-diff-line-row');

      const range = document.createRange();
      range.setStart(...contentPoint(row, 6));
      range.setEnd(...contentPoint(row, 12));
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      await act(async () => row?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
      await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'U', bubbles: true })));

      // The target picker (parity with the message-selection popover) is present
      // and offers main + the published side chat + "new side chat".
      const select = document.querySelector<HTMLSelectElement>('[data-diff-selection-ui="comment"] select');
      expect(select).not.toBeNull();
      const optionValues = [...(select?.options ?? [])].map((option) => option.value);
      expect(optionValues).toEqual(['main', sideChatId, 'new']);

      // Choose the side chat and submit; the comment must be routed to it.
      await act(async () => {
        if (!select) return;
        select.value = sideChatId;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      const textarea = document.querySelector<HTMLTextAreaElement>('textarea');
      await act(async () => {
        if (!textarea) return;
        const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        setValue?.call(textarea, 'Comentário para o lateral.');
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const addButton = [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.getAttribute('aria-label') === 'Add to chat');
      await act(async () => addButton?.click());
      // Let dispatchReviewComment resolve its rAF waits. Poll frame by frame
      // instead of a fixed timeout so the assertion is load-independent.
      for (let attempt = 0; attempt < 30 && addEvents.length === 0; attempt += 1) {
        await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      }

      // Routed to the side chat, not the main chat.
      expect(onSendLineComment).not.toHaveBeenCalled();
      expect(addEvents.some((detail) => detail.targetConversationId === sideChatId && detail.comment === 'Comentário para o lateral.')).toBe(true);
    } finally {
      window.removeEventListener('lilka:work:add-review-to-chat', onAdd);
      registerSideChatCreateHandler(null);
      registerSideChatOpenTabHandler(null);
      publishSideChatTargets(null, []);
    }
  });

  it('renders review context as an app attachment card', async () => {
    await act(async () => root.render(<ReviewCommentAttachmentCard attachment={review} onRemove={() => undefined} />));
    expect(container.textContent).toContain('src/example.ts:12');
    expect(container.textContent).toContain('const answer = 42');
    expect(container.textContent).toContain('Extraia isso para uma constante compartilhada.');
    expect(container.querySelector('[aria-label="Remove comment on src/example.ts, line 12"]')).not.toBeNull();
  });

  it('clears the active selection sticks with Escape without touching submitted comments', async () => {
    await act(async () =>
      root.render(
        <ChangesPanel
          changes={[
            {
              path: 'src/example.ts',
              status: 'modified',
              hunks: [{ oldStart: 1, oldCount: 1, newStart: 1, newCount: 1, lines: [{ type: '+', content: 'selected text', newLineNumber: 1 }] }],
            },
          ]}
          isLoading={false}
          error={null}
          onSendLineComment={() => undefined}
        />,
      ),
    );

    const row = container.querySelector<HTMLElement>('.lk-diff-line-row');

    const range = document.createRange();
    range.setStart(...contentPoint(row, 0));
    range.setEnd(...contentPoint(row, 8));
    window.getSelection()?.addRange(range);
    await act(async () => row?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    expect(container.querySelector('[data-diff-selection-ui="stick"]')).not.toBeNull();

    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(container.querySelector('[data-diff-selection-ui="stick"]')).toBeNull();
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('clears the active selection sticks when clicking outside them', async () => {
    await act(async () =>
      root.render(
        <ChangesPanel
          changes={[
            {
              path: 'src/example.ts',
              status: 'modified',
              hunks: [{ oldStart: 1, oldCount: 1, newStart: 1, newCount: 1, lines: [{ type: '+', content: 'selected text', newLineNumber: 1 }] }],
            },
          ]}
          isLoading={false}
          error={null}
          onSendLineComment={() => undefined}
        />,
      ),
    );

    const row = container.querySelector<HTMLElement>('.lk-diff-line-row');

    const range = document.createRange();
    range.setStart(...contentPoint(row, 0));
    range.setEnd(...contentPoint(row, 8));
    window.getSelection()?.addRange(range);
    await act(async () => row?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    expect(container.querySelector('[data-diff-selection-ui="stick"]')).not.toBeNull();

    await act(async () => document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })));
    expect(container.querySelector('[data-diff-selection-ui="stick"]')).toBeNull();
  });

  it('lets the user edit and delete a pinned diff comment marker', async () => {
    const onSendLineComment = mock(() => undefined);
    const removeEvents: Array<{ id: string }> = [];
    const updateEvents: Array<{ id: string; comment: string }> = [];
    window.addEventListener('lilka:work:remove-review-from-chat', (event) => {
      removeEvents.push((event as CustomEvent<{ id: string }>).detail);
    });
    window.addEventListener('lilka:work:update-review-to-chat', (event) => {
      const detail = (event as CustomEvent<{ id: string; comment: string }>).detail;
      updateEvents.push({ id: detail.id, comment: detail.comment });
    });
    await act(async () =>
      root.render(
        <ChangesPanel
          changes={[
            {
              path: 'src/example.ts',
              status: 'modified',
              hunks: [{ oldStart: 1, oldCount: 1, newStart: 1, newCount: 1, lines: [{ type: '+', content: 'selected text', newLineNumber: 1 }] }],
            },
          ]}
          isLoading={false}
          error={null}
          onSendLineComment={onSendLineComment}
        />,
      ),
    );

    const row = container.querySelector<HTMLElement>('.lk-diff-line-row');

    const range = document.createRange();
    range.setStart(...contentPoint(row, 0));
    range.setEnd(...contentPoint(row, 8));
    window.getSelection()?.addRange(range);
    await act(async () => row?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'A', bubbles: true })));
    const textarea = document.querySelector<HTMLTextAreaElement>('textarea');
    await act(async () => {
      if (!textarea) return;
      const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setValue?.call(textarea, 'Primeiro comentário');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () =>
      [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.getAttribute('aria-label') === 'Add to chat')?.click(),
    );

    const marker = container.querySelector<HTMLButtonElement>('[aria-label="Open comment"]');
    expect(marker).not.toBeNull();
    await act(async () => marker?.click());
    const editArea = document.querySelector<HTMLTextAreaElement>('textarea');
    expect(editArea?.value).toBe('Primeiro comentário');
    await act(async () => {
      if (!editArea) return;
      const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setValue?.call(editArea, 'Comentário atualizado');
      editArea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.getAttribute('aria-label') === 'Save')?.click());
    expect(container.querySelector<HTMLButtonElement>('[aria-label="Open comment"]')?.title).toBe('Comentário atualizado');
    expect(updateEvents).toHaveLength(1);
    expect(updateEvents[0]?.comment).toBe('Comentário atualizado');

    const submittedId = onSendLineComment.mock.calls[0]?.[0]?.id;
    expect(submittedId).toBeTruthy();

    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Open comment"]')?.click());
    await act(async () =>
      [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.getAttribute('aria-label') === 'Delete')?.click(),
    );
    expect(container.querySelector('[data-diff-selection-ui="marker"]')).toBeNull();
    expect(removeEvents).toEqual([{ id: submittedId }]);
  });

  it('keeps diff expansion separate from the explicit open-file action', async () => {
    const onOpenFile = mock(() => undefined);
    await act(async () =>
      root.render(
        <ChangesPanel
          changes={[
            { path: 'src/open.ts', status: 'modified', hunks: [{ oldStart: 1, oldCount: 1, newStart: 1, newCount: 1, lines: [] }] },
            { path: 'src/deleted.ts', status: 'deleted', hunks: [] },
          ]}
          isLoading={false}
          error={null}
          onOpenFile={onOpenFile}
        />,
      ),
    );

    const openCard = container.querySelector<HTMLElement>('[data-change-path="src/open.ts"]');
    await act(async () => openCard?.querySelector<HTMLButtonElement>('[aria-expanded]')?.click());
    expect(openCard?.querySelector('[aria-expanded]')?.getAttribute('aria-expanded')).toBe('false');
    expect(openCard?.querySelector('.lk-diff-line-row')).toBeNull();
    expect(onOpenFile).not.toHaveBeenCalled();

    const openFullFileButton = openCard?.querySelector<HTMLButtonElement>('[aria-label="View full file in Files: src/open.ts"]');
    expect(openFullFileButton?.title).toBe('View full file in Files');
    const openFullFileIcon = openFullFileButton?.querySelector<SVGElement>('svg');
    expect(openFullFileIcon?.classList.contains('lucide-scan-text')).toBe(true);
    expect(openFullFileIcon?.style.color).toBe('var(--lk-fg)');
    openFullFileButton?.focus();
    expect(document.activeElement).toBe(openFullFileButton);
    await act(async () => openFullFileButton?.dispatchEvent(new MouseEvent('pointerup', { bubbles: true })));
    expect(document.activeElement).not.toBe(openFullFileButton);
    await act(async () => openFullFileButton?.click());
    expect(onOpenFile).toHaveBeenCalledWith(expect.objectContaining({ path: 'src/open.ts', status: 'modified' }));
    const deletedFileButton = container.querySelector<HTMLButtonElement>('[aria-label="Deleted file: src/deleted.ts"]');
    expect(deletedFileButton?.disabled).toBe(true);
    expect(deletedFileButton?.style.opacity).toBe('1');
    expect(deletedFileButton?.querySelector<SVGElement>('svg')?.style.color).toBe('var(--lk-fg)');
  });

  it('keeps offscreen files expanded while mounting their diff only near the viewport', async () => {
    const originalObserver = globalThis.IntersectionObserver;
    const observers: Array<{ callback: (entries: Array<{ isIntersecting: boolean }>) => void; disconnected: boolean }> = [];
    globalThis.IntersectionObserver = class {
      state: (typeof observers)[number];
      constructor(callback: (typeof observers)[number]['callback']) {
        this.state = { callback, disconnected: false };
        observers.push(this.state);
      }
      observe() {}
      disconnect() {
        this.state.disconnected = true;
      }
    } as unknown as typeof IntersectionObserver;
    try {
      const changes = ['first.ts', 'second.ts'].map((path) => ({
        path,
        status: 'modified' as const,
        additions: 1,
        deletions: 0,
        hunks: [{ oldStart: 1, oldCount: 0, newStart: 1, newCount: 1, lines: [{ type: '+' as const, content: 'const answer = 42;', newLineNumber: 1 }] }],
      }));
      await act(async () => root.render(<ChangesPanel changes={changes} isLoading={false} error={null} />));
      expect(container.querySelectorAll('[aria-expanded="true"]')).toHaveLength(2);
      expect(container.querySelectorAll('[data-diff-placeholder]')).toHaveLength(2);
      expect(container.querySelectorAll('.lk-diff-line-row')).toHaveLength(0);
      await act(async () => observers[0].callback([{ isIntersecting: true }]));
      expect(container.querySelectorAll('.lk-diff-line-row')).toHaveLength(1);
      expect(container.querySelectorAll('[data-diff-placeholder]')).toHaveLength(1);
      expect(observers[0].disconnected).toBe(true);
    } finally {
      globalThis.IntersectionObserver = originalObserver;
    }
  });

  it('opens every file with syntax colors and lets users collapse files independently across refreshes', async () => {
    const changes = ['src/first.ts', 'src/second.ts'].map((path) => ({
      path,
      status: 'modified' as const,
      hunks: [
        {
          oldStart: 1,
          oldCount: 1,
          newStart: 1,
          newCount: 1,
          lines: [{ type: '+' as const, content: 'const html = "<img src=x onerror=alert(1)>";', newLineNumber: 1 }],
        },
      ],
    }));
    await act(async () => root.render(<ChangesPanel changes={changes} isLoading={false} error={null} />));
    expect(container.querySelectorAll('[aria-expanded="true"]')).toHaveLength(2);
    expect(container.querySelectorAll('.hljs-keyword')).toHaveLength(2);
    expect(container.querySelector('img')).toBeNull();
    const first = container.querySelector<HTMLElement>('[data-change-path="src/first.ts"]');
    const toggle = first?.querySelector<HTMLButtonElement>('[aria-expanded]');
    await act(async () => toggle?.click());
    expect(first?.querySelector('.lk-diff-line-row')).toBeNull();
    expect(container.querySelector('[data-change-path="src/second.ts"] .lk-diff-line-row')).not.toBeNull();
    await act(async () => root.render(<ChangesPanel changes={changes.map((entry) => ({ ...entry }))} isLoading={false} error={null} />));
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    await act(async () => toggle?.click());
    expect(first?.querySelector('.hljs-string')?.textContent).toBe('"<img src=x onerror=alert(1)>"');
  });

  it('mounts large diffs progressively instead of blocking on every line', async () => {
    const lines = Array.from({ length: 2_000 }, (_, index) => ({ type: '+' as const, content: `line ${index}`, newLineNumber: index + 1 }));
    expect(limitDiffHunks([{ oldStart: 0, oldCount: 0, newStart: 1, newCount: lines.length, lines }], 240)[0]?.lines).toHaveLength(240);

    await act(async () =>
      root.render(
        <ChangesPanel
          changes={[{ path: 'package-lock.json', status: 'modified', hunks: [{ oldStart: 0, oldCount: 0, newStart: 1, newCount: lines.length, lines }] }]}
          isLoading={false}
          error={null}
        />,
      ),
    );

    expect(container.querySelector('[aria-expanded]')?.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelectorAll('.lk-diff-line-row')).toHaveLength(240);
    const more = container.querySelector<HTMLButtonElement>('[aria-label="Load more lines from package-lock.json"]');
    expect(more).not.toBeNull();
    await act(async () => more?.click());
    expect(container.querySelectorAll('.lk-diff-line-row')).toHaveLength(740);
    const toggle = container.querySelector<HTMLButtonElement>('[aria-expanded]');
    await act(async () => toggle?.click());
    expect(container.querySelectorAll('.lk-diff-line-row')).toHaveLength(0);
    await act(async () => toggle?.click());
    expect(container.querySelectorAll('.lk-diff-line-row')).toHaveLength(740);
  });

  it('caps the number of file cards and reveals more as the user scrolls down', async () => {
    const changes = Array.from({ length: 130 }, (_, index) => ({
      path: `src/file-${String(index).padStart(3, '0')}.ts`,
      status: 'modified' as const,
      hunks: [{ oldStart: 1, oldCount: 1, newStart: 1, newCount: 1, lines: [{ type: '+' as const, content: `const n = ${index}`, newLineNumber: 1 }] }],
    }));

    await act(async () => root.render(<ChangesPanel changes={changes} isLoading={false} error={null} />));

    // Only the initial batch of file cards is mounted (50), not all 130 — this is
    // what keeps a huge diff from flooding the DOM and appearing blank/frozen.
    expect(container.querySelectorAll('[data-change-path]')).toHaveLength(50);
    expect(container.querySelector('[data-change-path="src/file-000.ts"]')).not.toBeNull();
    expect(container.querySelector('[data-change-path="src/file-060.ts"]')).toBeNull();

    // A hidden-count hint is shown, but there is NO load-more button — loading is
    // driven purely by scrolling toward the bottom.
    expect(container.textContent).toContain('80 more files not shown');
    expect(container.querySelector('[aria-label="Show 50 more files"]')).toBeNull();

    const scroller = container.querySelector<HTMLElement>('[aria-label="Changes list"]');
    if (!scroller) throw new Error('Missing changes scroller');
    // Simulate the reader scrolling near the bottom of the list.
    const scrollNearBottom = () => {
      Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 4000 });
      Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 800 });
      Object.defineProperty(scroller, 'scrollTop', { configurable: true, value: 3000, writable: true });
      scroller.dispatchEvent(new Event('scroll'));
    };

    await act(async () => scrollNearBottom());
    expect(container.querySelectorAll('[data-change-path]')).toHaveLength(100);
    expect(container.querySelector('[data-change-path="src/file-060.ts"]')).not.toBeNull();

    // Scrolling again reveals the remainder and removes the footer hint.
    await act(async () => scrollNearBottom());
    expect(container.querySelectorAll('[data-change-path]')).toHaveLength(130);
    expect(container.textContent).not.toContain('more files not shown');
    expect(container.querySelector('[data-change-path="src/file-129.ts"]')).not.toBeNull();
  });

  it('renders a minimal branch/HEAD header and recent commits shortcut in the Clean worktree state', async () => {
    const onViewRecentCommits = mock(() => undefined);
    await act(async () =>
      root.render(
        <ChangesPanel
          changes={[]}
          isLoading={false}
          error={null}
          showHeader={false}
          emptyTitle="Clean worktree"
          cleanHeaderBranch="dev"
          cleanHeaderCommit="a1b2c3d"
          onViewRecentCommits={onViewRecentCommits}
        />,
      ),
    );

    const cleanHeader = container.querySelector('[data-git-clean-header="true"]');
    expect(cleanHeader).not.toBeNull();
    expect(cleanHeader?.textContent).toContain('dev');
    expect(cleanHeader?.textContent).toContain('a1b2c3d');
    const commitsBtn = cleanHeader?.querySelector<HTMLButtonElement>('button');
    expect(commitsBtn?.textContent).toContain('Recent commits');
    await act(async () => commitsBtn?.click());
    expect(onViewRecentCommits).toHaveBeenCalledTimes(1);
  });
});

describe('buildComposerSubmission', () => {
  it('converts review cards into prompt context and keeps only real file attachments', () => {
    const file: ChatComposerAttachment = {
      kind: 'file',
      id: 'file-1',
      name: 'notes.md',
      extension: 'md',
      size: 10,
      path: '/tmp/notes.md',
    };
    const submission = buildComposerSubmission('Ajuste isso.', [file, review]);

    expect(submission.text).toContain('Ajuste isso.');
    expect(submission.text).toContain('Comment on src/example.ts:12');
    expect(submission.text).toContain('> const answer = 42');
    expect(submission.text).toContain(review.comment);
    expect(submission.attachments).toEqual([file]);
  });

  it('omits :0 for non-line-numbered sources and formats multi-line quotes cleanly', () => {
    const webReview: ReviewCommentAttachment = {
      kind: 'review-comment',
      id: 'review-web-1',
      filePath: 'Docs (https://example.com/docs)',
      line: 0,
      selectedText: 'First line\nSecond line',
      comment: 'Follow this API spec.',
      sourceKind: 'web',
    };
    const submission = buildComposerSubmission('', [webReview]);

    expect(submission.text).toContain('Comment on Docs (https://example.com/docs)');
    expect(submission.text).not.toContain(':0');
    expect(submission.text).toContain('> First line\n> Second line');
    expect(submission.text).toContain('Follow this API spec.');
  });
});

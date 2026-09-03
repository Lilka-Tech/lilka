import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ChangesPanel, limitDiffHunks } from '@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel';
import {
  buildComposerSubmission,
  type ChatComposerAttachment,
  type ReviewCommentAttachment,
  ReviewCommentAttachmentCard,
} from '@/client/lilka/features/chat/components/ChatComposer/ChatComposer';

let root: Root;
let container: HTMLDivElement;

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
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
      HTMLTextAreaElement: browser.HTMLTextAreaElement,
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

  it('shows adjustable selection sticks and opens the comment editor from the plus button', async () => {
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

    expect(container.querySelector('textarea')).toBeNull();
    await act(async () => container.querySelector<HTMLButtonElement>('[data-change-path="src/example.ts"] [aria-expanded]')?.click());

    const row = container.querySelector<HTMLElement>('.lk-diff-line-row');
    const contentNode = row?.querySelectorAll('span')[2]?.firstChild;
    expect(contentNode).toBeTruthy();
    const range = document.createRange();
    range.setStart(contentNode!, 6);
    range.setEnd(contentNode!, 12);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    await act(async () => row?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));

    expect(container.querySelector('textarea')).toBeNull();
    const selectionButton = container.querySelector<HTMLButtonElement>('[aria-label="Adicionar comentário à seleção"]');
    expect(selectionButton).not.toBeNull();
    await act(async () => selectionButton?.click());

    const textarea = container.querySelector<HTMLTextAreaElement>('textarea');
    expect(textarea).not.toBeNull();
    expect(container.textContent).toContain('answer');
    await act(async () => {
      if (!textarea) return;
      const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setValue?.call(textarea, 'Use um nome mais descritivo.');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const addButton = [...container.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Adicionar ao chat'));
    await act(async () => addButton?.click());

    expect(onSendLineComment).toHaveBeenCalledWith({
      filePath: 'src/example.ts',
      line: 12,
      content: 'answer',
      comment: 'Use um nome mais descritivo.',
    });
  });

  it('renders review context as an app attachment card', async () => {
    await act(async () => root.render(<ReviewCommentAttachmentCard attachment={review} onRemove={() => undefined} />));
    expect(container.textContent).toContain('src/example.ts:12');
    expect(container.textContent).toContain('const answer = 42');
    expect(container.textContent).toContain('Extraia isso para uma constante compartilhada.');
    expect(container.querySelector('[aria-label="Remover comentário em src/example.ts, linha 12"]')).not.toBeNull();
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
    await act(async () => container.querySelector<HTMLButtonElement>('[data-change-path="src/example.ts"] [aria-expanded]')?.click());
    const row = container.querySelector<HTMLElement>('.lk-diff-line-row');
    const contentNode = row?.querySelectorAll('span')[2]?.firstChild;
    const range = document.createRange();
    range.setStart(contentNode!, 0);
    range.setEnd(contentNode!, 8);
    window.getSelection()?.addRange(range);
    await act(async () => row?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    expect(container.querySelector('[aria-label="Adicionar comentário à seleção"]')).not.toBeNull();

    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(container.querySelector('[aria-label="Adicionar comentário à seleção"]')).toBeNull();
    expect(container.querySelector('textarea')).toBeNull();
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
    await act(async () => container.querySelector<HTMLButtonElement>('[data-change-path="src/example.ts"] [aria-expanded]')?.click());
    const row = container.querySelector<HTMLElement>('.lk-diff-line-row');
    const contentNode = row?.querySelectorAll('span')[2]?.firstChild;
    const range = document.createRange();
    range.setStart(contentNode!, 0);
    range.setEnd(contentNode!, 8);
    window.getSelection()?.addRange(range);
    await act(async () => row?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    expect(container.querySelector('[aria-label="Adicionar comentário à seleção"]')).not.toBeNull();

    await act(async () => document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })));
    expect(container.querySelector('[aria-label="Adicionar comentário à seleção"]')).toBeNull();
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
    expect(onOpenFile).not.toHaveBeenCalled();

    await act(async () => openCard?.querySelector<HTMLButtonElement>('[aria-label="Abrir arquivo src/open.ts"]')?.click());
    expect(onOpenFile).toHaveBeenCalledWith(expect.objectContaining({ path: 'src/open.ts', status: 'modified' }));
    expect(container.querySelector<HTMLButtonElement>('[aria-label="Arquivo removido: src/deleted.ts"]')?.disabled).toBe(true);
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
    await act(async () => container.querySelector<HTMLButtonElement>('[data-change-path="package-lock.json"] [aria-expanded]')?.click());
    expect(container.querySelectorAll('.lk-diff-line-row')).toHaveLength(240);
    expect(container.querySelector('[aria-label="Carregar mais linhas de package-lock.json"]')).not.toBeNull();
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
    expect(submission.text).toContain('Comentário em src/example.ts:12');
    expect(submission.text).toContain('> const answer = 42');
    expect(submission.text).toContain(review.comment);
    expect(submission.attachments).toEqual([file]);
  });
});

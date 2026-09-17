import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import type { PinnedMessageComment } from '@/client/lilka/features/chat/components/MessagesList/markdownSelectionModel';
import { applyMessageHighlights, clearMessageHighlights } from '@/client/lilka/features/chat/components/MessagesList/messageHighlights';

let root: HTMLElement;

function setupDom() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    NodeFilter: browser.NodeFilter,
    Range: browser.Range,
  });
}

/** Builds a pin from a source string by anchoring on a substring occurrence. */
function pin(id: string, source: string, needle: string, occurrence = 0): PinnedMessageComment {
  let from = -1;
  for (let i = 0; i <= occurrence; i += 1) from = source.indexOf(needle, from + 1);
  const startChar = from;
  return { id, anchor: { startChar, endChar: startChar + needle.length }, selectedText: needle, comment: `c-${id}` };
}

/** Concatenated text content of all highlight marks, in document order. */
function highlightedText(): string {
  return Array.from(root.querySelectorAll('[data-message-comment-highlight]'))
    .map((mark) => mark.textContent ?? '')
    .join('');
}

describe('applyMessageHighlights', () => {
  beforeEach(() => {
    setupDom();
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  afterEach(() => {
    root.remove();
  });

  it('highlights a passage that spans multiple inline elements (bold + plain)', () => {
    const source = 'Hello **bold** world';
    // react-markdown renders: <p>Hello <strong>bold</strong> world</p>
    root.innerHTML = '<p>Hello <strong>bold</strong> world</p>';
    // Select "bold world" (spans the <strong> and the trailing text node).
    applyMessageHighlights(root, source, [pin('1', source, 'bold** world')]);
    const marks = root.querySelectorAll('[data-message-comment-highlight]');
    // Two text nodes are wrapped: "bold" (inside strong) and " world".
    expect(marks.length).toBeGreaterThanOrEqual(2);
    expect(highlightedText()).toContain('bold');
    expect(highlightedText()).toContain('world');
  });

  it('highlights across a code block without disturbing structure', () => {
    const source = 'run this:\n\n```\nnpm test\n```\n';
    root.innerHTML = '<p>run this:</p><pre><code>npm test\n</code></pre>';
    applyMessageHighlights(root, source, [pin('1', source, 'npm test')]);
    expect(highlightedText()).toContain('npm test');
    // The <pre><code> structure is preserved (mark lives inside <code>).
    expect(root.querySelector('pre code [data-message-comment-highlight]')).not.toBeNull();
  });

  it('highlights list items rendered as separate text nodes', () => {
    const source = '- alpha\n- beta\n- gamma';
    root.innerHTML = '<ul><li>alpha</li><li>beta</li><li>gamma</li></ul>';
    applyMessageHighlights(root, source, [pin('1', source, 'beta')]);
    expect(highlightedText()).toBe('beta');
    expect(root.querySelector('li [data-message-comment-highlight]')?.textContent).toBe('beta');
  });

  it('highlights a GFM table cell', () => {
    const source = '| Name | Role |\n| --- | --- |\n| Ada | Eng |\n';
    root.innerHTML = '<table><thead><tr><th>Name</th><th>Role</th></tr></thead><tbody><tr><td>Ada</td><td>Eng</td></tr></tbody></table>';
    applyMessageHighlights(root, source, [pin('1', source, 'Ada')]);
    expect(highlightedText()).toBe('Ada');
    expect(root.querySelector('td [data-message-comment-highlight]')?.textContent).toBe('Ada');
  });

  it('anchors the correct occurrence when the source repeats the passage', () => {
    const source = 'the cat and the dog';
    root.innerHTML = '<p>the cat and the dog</p>';
    // Anchor the SECOND "the" (source offset 12).
    applyMessageHighlights(root, source, [pin('1', source, 'the', 1)]);
    const mark = root.querySelector('[data-message-comment-highlight]');
    expect(mark?.textContent).toBe('the');
    // It must be the second occurrence: preceding text is "the cat and ".
    const before = mark?.previousSibling?.textContent ?? '';
    expect(before).toContain('the cat and');
  });

  it('applies multiple pins simultaneously and is idempotent on re-apply', () => {
    const source = 'one two three four';
    root.innerHTML = '<p>one two three four</p>';
    const pins = [pin('1', source, 'two'), pin('2', source, 'four')];
    applyMessageHighlights(root, source, pins);
    expect(root.querySelectorAll('[data-message-comment-highlight]').length).toBe(2);
    // Re-applying does not accumulate marks (clears first).
    applyMessageHighlights(root, source, pins);
    expect(root.querySelectorAll('[data-message-comment-highlight]').length).toBe(2);
    expect(root.textContent).toBe('one two three four');
  });

  it('appends a clickable marker after the highlight and invokes onMarkerClick', () => {
    const source = 'click me here';
    root.innerHTML = '<p>click me here</p>';
    const clicked: string[] = [];
    applyMessageHighlights(root, source, [pin('c1', source, 'me')], {
      onMarkerClick: (id) => clicked.push(id),
      markerLabel: 'Abrir comentário',
    });
    const marker = root.querySelector<HTMLButtonElement>('[data-message-comment-marker]');
    expect(marker).not.toBeNull();
    expect(marker?.getAttribute('aria-label')).toBe('Abrir comentário');
    marker?.dispatchEvent(new window.Event('click', { bubbles: true }));
    expect(clicked).toEqual(['c1']);
  });

  it('clearMessageHighlights restores the original text content', () => {
    const source = 'restore this text';
    root.innerHTML = '<p>restore this text</p>';
    applyMessageHighlights(root, source, [pin('1', source, 'this')]);
    expect(root.querySelector('[data-message-comment-highlight]')).not.toBeNull();
    clearMessageHighlights(root);
    expect(root.querySelector('[data-message-comment-highlight]')).toBeNull();
    expect(root.querySelector('[data-message-comment-marker]')).toBeNull();
    expect(root.textContent).toBe('restore this text');
  });
});

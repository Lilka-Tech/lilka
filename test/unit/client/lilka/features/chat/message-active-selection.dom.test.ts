import { beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { applyActiveSelection, updateActiveSelectionMarks } from '@/client/lilka/features/chat/components/MessagesList/messageActiveSelection';

describe('messageActiveSelection', () => {
  beforeEach(() => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
      Node: browser.Node,
      NodeFilter: browser.NodeFilter,
    });
  });

  it('updates highlight marks without recreating resize sticks', () => {
    const source = 'alpha bravo charlie';
    const root = document.createElement('div');
    root.innerHTML = '<p>alpha bravo charlie</p>';
    document.body.appendChild(root);

    applyActiveSelection(root, source, { startChar: 0, endChar: 5 }, { onStartDrag: () => {}, onEndDrag: () => {} });
    const sticksBefore = root.querySelectorAll('[data-message-selection-stick]');
    expect(sticksBefore.length).toBe(2);

    updateActiveSelectionMarks(root, source, { startChar: 0, endChar: 5 });
    expect(root.querySelector('[data-message-active-selection]')?.textContent).toBe('alpha');
    expect(root.querySelectorAll('[data-message-selection-stick]').length).toBe(2);
    expect(root.contains(sticksBefore[0]!)).toBe(true);
    expect(root.contains(sticksBefore[1]!)).toBe(true);

    root.remove();
  });
});

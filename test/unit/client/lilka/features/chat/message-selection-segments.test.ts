import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import {
  captureMessageSelection,
  expandSelectionRanges,
  filePathForSelection,
  type SegmentBinding,
  selectionTextFromRanges,
} from '@/client/lilka/features/chat/components/MessagesList/messageSelectionSegments';

describe('messageSelectionSegments', () => {
  it('expands a cross-segment range in document order', () => {
    const bindings: SegmentBinding[] = [
      { key: 'reasoning:0', source: 'THINK', element: {} as HTMLElement },
      { key: 'tool:1:header', source: 'Tool Call', element: {} as HTMLElement },
      { key: 'text:2', source: 'ANSWER', element: {} as HTMLElement },
    ];
    const ranges = expandSelectionRanges(bindings, { segmentKey: 'reasoning:0', sourceChar: 2, index: 0 }, { segmentKey: 'text:2', sourceChar: 3, index: 2 });
    expect(ranges).toEqual([
      { segmentKey: 'reasoning:0', startChar: 2, endChar: 5 },
      { segmentKey: 'tool:1:header', startChar: 0, endChar: 9 },
      { segmentKey: 'text:2', startChar: 0, endChar: 3 },
    ]);
    expect(selectionTextFromRanges(bindings, ranges)).toBe('INK\nTool Call\nANS');
  });

  it('uses the message path without a segment suffix for default and cross selections', () => {
    expect(filePathForSelection('c1', 'm1', [{ segmentKey: 'default', startChar: 0, endChar: 3 }])).toBe('message:c1:m1');
    expect(
      filePathForSelection('c1', 'm1', [
        { segmentKey: 'reasoning:0', startChar: 0, endChar: 2 },
        { segmentKey: 'text:1', startChar: 0, endChar: 4 },
      ]),
    ).toBe('message:c1:m1');
    expect(filePathForSelection('c1', 'm1', [{ segmentKey: 'tool:1:input', startChar: 0, endChar: 3 }])).toBe('message:c1:m1:tool:1:input');
  });

  it('captures ELEMENT_NODE endpoints (triple-click / element-bounded drags across inline markup)', () => {
    const browser = new Window();
    const doc = browser.document;
    const prevNode = globalThis.Node;
    const prevNodeFilter = globalThis.NodeFilter;
    Object.assign(globalThis, { Node: browser.Node, NodeFilter: browser.NodeFilter });
    try {
      const root = doc.createElement('div');
      root.innerHTML = '<div data-message-selection-segment="default"><p>Use <strong>bold</strong> and <code>code</code> here.</p></div>';
      doc.body.appendChild(root);

      const p = root.querySelector('p')!;
      const range = doc.createRange();
      // Start on <p> before <strong> (child 1), end on <p> after <code> (child 4).
      range.setStart(p, 1);
      range.setEnd(p, 4);

      const sources = new Map([['default', 'Use **bold** and `code` here.']]);
      const captured = captureMessageSelection(root as unknown as HTMLElement, range as unknown as Range, sources);
      expect(captured).not.toBeNull();
      expect(captured?.selectedText).toBe('bold** and `code');
    } finally {
      Object.assign(globalThis, { Node: prevNode, NodeFilter: prevNodeFilter });
      browser.happyDOM.abort();
    }
  });

  it('clamps range endpoints that land on message padding or outside segments while intersecting segments inside root', () => {
    const browser = new Window();
    const doc = browser.document;
    const prevNode = globalThis.Node;
    const prevNodeFilter = globalThis.NodeFilter;
    Object.assign(globalThis, { Node: browser.Node, NodeFilter: browser.NodeFilter });
    try {
      const wrapper = doc.createElement('div');
      wrapper.innerHTML = `
        <div class="outside-before">Before</div>
        <div data-message-selection-root>
          <div class="padding-top"></div>
          <div data-message-selection-segment="s1"><p>First segment</p></div>
          <div class="gap"></div>
          <div data-message-selection-segment="s2"><p>Second segment</p></div>
          <div class="padding-bottom"></div>
        </div>
      `;
      doc.body.appendChild(wrapper);

      const root = wrapper.querySelector('[data-message-selection-root]') as unknown as HTMLElement;
      const outside = wrapper.querySelector('.outside-before')!;
      const paddingBottom = wrapper.querySelector('.padding-bottom')!;

      const range = doc.createRange();
      // Start outside root (on sibling before) and end on bottom padding inside root.
      range.setStart(outside.firstChild!, 0);
      range.setEnd(paddingBottom, 0);

      const sources = new Map([
        ['s1', 'First segment'],
        ['s2', 'Second segment'],
      ]);
      const captured = captureMessageSelection(root, range as unknown as Range, sources);
      expect(captured).not.toBeNull();
      expect(captured?.ranges).toHaveLength(2);
      expect(captured?.selectedText).toBe('First segment\nSecond segment');
    } finally {
      Object.assign(globalThis, { Node: prevNode, NodeFilter: prevNodeFilter });
      browser.happyDOM.abort();
    }
  });
});

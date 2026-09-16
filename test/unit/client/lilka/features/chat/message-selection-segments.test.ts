import { describe, expect, it } from 'bun:test';
import { expandSelectionRanges, filePathForSelection, selectionTextFromRanges, type SegmentBinding } from '@/client/lilka/features/chat/components/MessagesList/messageSelectionSegments';

describe('messageSelectionSegments', () => {
  it('expands a cross-segment range in document order', () => {
    const bindings: SegmentBinding[] = [
      { key: 'reasoning:0', source: 'THINK', element: {} as HTMLElement },
      { key: 'tool:1:header', source: 'Tool Call', element: {} as HTMLElement },
      { key: 'text:2', source: 'ANSWER', element: {} as HTMLElement },
    ];
    const ranges = expandSelectionRanges(
      bindings,
      { segmentKey: 'reasoning:0', sourceChar: 2, index: 0 },
      { segmentKey: 'text:2', sourceChar: 3, index: 2 },
    );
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
});

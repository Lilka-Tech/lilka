import { describe, expect, it } from 'bun:test';
import {
  clampLine,
  clampOffset,
  computeDiffCommentPopoverPosition,
  type DiffSelection,
  isPrintableCommentKey,
  linePinnedRole,
  normalizeSelection,
  type PinnedDiffComment,
  pointComesBefore,
  selectionLineNumber,
  selectionText,
} from '@/client/lilka/features/chat/components/ChangesPanel/diffSelectionModel';
import type { DiffLine } from '@/server/lilka/projects/worktrees/domain/file-change.types';

const lines: DiffLine[] = [
  { type: '+', content: 'const value = 1;', newLineNumber: 1 },
  { type: '+', content: '  .map(|head| head.trim())', newLineNumber: 2 },
  { type: '+', content: '  .collect::<Result<Vec<_>>>()?', newLineNumber: 3 },
];

describe('pointComesBefore', () => {
  it('orders by line first', () => {
    expect(pointComesBefore({ line: 0, offset: 9 }, { line: 1, offset: 0 })).toBe(true);
    expect(pointComesBefore({ line: 2, offset: 0 }, { line: 1, offset: 9 })).toBe(false);
  });

  it('orders by offset within the same line', () => {
    expect(pointComesBefore({ line: 1, offset: 2 }, { line: 1, offset: 8 })).toBe(true);
    expect(pointComesBefore({ line: 1, offset: 8 }, { line: 1, offset: 2 })).toBe(false);
  });

  it('is strict — identical points are not "before"', () => {
    expect(pointComesBefore({ line: 1, offset: 3 }, { line: 1, offset: 3 })).toBe(false);
  });
});

describe('clampLine', () => {
  it('keeps valid indices', () => {
    expect(clampLine(lines, 0)).toBe(0);
    expect(clampLine(lines, 2)).toBe(2);
  });

  it('clamps out-of-range, negative, NaN and non-integer indices', () => {
    expect(clampLine(lines, 99)).toBe(2);
    expect(clampLine(lines, -5)).toBe(0);
    expect(clampLine(lines, Number.NaN)).toBe(0);
    expect(clampLine(lines, 1.9)).toBe(1);
  });

  it('returns 0 for an empty diff', () => {
    expect(clampLine([], 3)).toBe(0);
  });
});

describe('clampOffset', () => {
  it('clamps to the line content length', () => {
    expect(clampOffset(lines, 0, -5)).toBe(0);
    expect(clampOffset(lines, 0, 999)).toBe(lines[0]!.content.length);
    expect(clampOffset(lines, 0, 5)).toBe(5);
  });

  it('accepts the exact line length as a boundary', () => {
    expect(clampOffset(lines, 0, lines[0]!.content.length)).toBe(lines[0]!.content.length);
  });

  it('clamps the line index into range before measuring the offset', () => {
    // Out-of-range / negative / NaN line indices resolve to the nearest real line
    // (last, first, first) rather than silently treating the line as empty.
    expect(clampOffset(lines, 99, 3)).toBe(3); // clamps to line 2 (length 31), offset 3 valid
    expect(clampOffset(lines, -1, 3)).toBe(3); // clamps to line 0 (length 16), offset 3 valid
    expect(clampOffset(lines, Number.NaN, 3)).toBe(3); // clamps to line 0
  });

  it('clamps the offset against the resolved line length', () => {
    const shortLine: DiffLine[] = [{ type: '+', content: 'ab', newLineNumber: 1 }];
    expect(clampOffset(shortLine, 99, 5)).toBe(2); // clamped line has length 2
  });

  it('returns 0 for an empty diff regardless of index', () => {
    expect(clampOffset([], 99, 3)).toBe(0);
  });

  it('treats NaN offset as 0', () => {
    expect(clampOffset(lines, 0, Number.NaN)).toBe(0);
  });
});

describe('normalizeSelection', () => {
  it('returns a forward selection when endpoints are already ordered', () => {
    expect(normalizeSelection(lines, { line: 0, offset: 2 }, { line: 2, offset: 4 })).toEqual({
      start: { line: 0, offset: 2 },
      end: { line: 2, offset: 4 },
    });
  });

  it('swaps reversed endpoints (bottom-up drag)', () => {
    expect(normalizeSelection(lines, { line: 2, offset: 4 }, { line: 0, offset: 2 })).toEqual({
      start: { line: 0, offset: 2 },
      end: { line: 2, offset: 4 },
    });
  });

  it('handles a single-line selection', () => {
    expect(normalizeSelection(lines, { line: 0, offset: 2 }, { line: 0, offset: 8 })).toEqual({
      start: { line: 0, offset: 2 },
      end: { line: 0, offset: 8 },
    });
  });

  it('swaps a reversed selection within the same line', () => {
    expect(normalizeSelection(lines, { line: 0, offset: 8 }, { line: 0, offset: 2 })).toEqual({
      start: { line: 0, offset: 2 },
      end: { line: 0, offset: 8 },
    });
  });

  it('keeps distinct lines even when offsets match', () => {
    expect(normalizeSelection(lines, { line: 0, offset: 3 }, { line: 1, offset: 3 })).toEqual({
      start: { line: 0, offset: 3 },
      end: { line: 1, offset: 3 },
    });
  });

  it('clamps out-of-range offsets so a selection is still produced', () => {
    expect(normalizeSelection(lines, { line: 0, offset: -3 }, { line: 1, offset: 999 })).toEqual({
      start: { line: 0, offset: 0 },
      end: { line: 1, offset: lines[1]!.content.length },
    });
  });

  it('clamps phantom line indices beyond the diff into the last real line', () => {
    // Endpoints resolved to lines that no longer exist (e.g. clipped diff) must not
    // leak through as a selection spanning non-existent rows.
    expect(normalizeSelection(lines, { line: 50, offset: 0 }, { line: 99, offset: 0 })).toBeNull();
  });

  it('returns null when both endpoints resolve to the same caret', () => {
    expect(normalizeSelection(lines, { line: 1, offset: 3 }, { line: 1, offset: 3 })).toBeNull();
  });

  it('returns null when clamping collapses both endpoints onto the same caret', () => {
    const emptyLine: DiffLine[] = [{ type: '+', content: '', newLineNumber: 1 }];
    expect(normalizeSelection(emptyLine, { line: 0, offset: 5 }, { line: 0, offset: -3 })).toBeNull();
  });

  it('returns null for an empty diff', () => {
    expect(normalizeSelection([], { line: 0, offset: 0 }, { line: 1, offset: 2 })).toBeNull();
  });

  it('produces text consistent with selectionText for a normalized range', () => {
    const result = normalizeSelection(lines, { line: 2, offset: 5 }, { line: 1, offset: 2 });
    expect(result).not.toBeNull();
    expect(selectionText(lines, result!)).toBe('.map(|head| head.trim())\n  .co');
  });
});

describe('selectionText', () => {
  it('extracts a single-line substring', () => {
    expect(selectionText(lines, { start: { line: 0, offset: 6 }, end: { line: 0, offset: 11 } })).toBe('value');
  });

  it('joins multi-line selections with newlines', () => {
    const selection: DiffSelection = { start: { line: 0, offset: 6 }, end: { line: 1, offset: 6 } };
    expect(selectionText(lines, selection)).toBe('value = 1;\n  .map');
  });

  it('yields a trailing empty segment when the selection ends at offset 0', () => {
    const selection: DiffSelection = { start: { line: 0, offset: 0 }, end: { line: 1, offset: 0 } };
    expect(selectionText(lines, selection)).toBe('const value = 1;\n');
  });
});

describe('selectionLineNumber', () => {
  it('uses oldLineNumber for removed lines', () => {
    const removed: DiffLine[] = [{ type: '-', content: 'gone', oldLineNumber: 5 }];
    expect(selectionLineNumber(removed, { start: { line: 0, offset: 0 }, end: { line: 0, offset: 1 } })).toBe(5);
  });

  it('uses newLineNumber for added and context lines', () => {
    expect(selectionLineNumber(lines, { start: { line: 1, offset: 0 }, end: { line: 1, offset: 1 } })).toBe(2);
  });

  it('falls back to 0 when the line number is missing', () => {
    const missing: DiffLine[] = [{ type: '+', content: 'x' }];
    expect(selectionLineNumber(missing, { start: { line: 0, offset: 0 }, end: { line: 0, offset: 1 } })).toBe(0);
  });

  it('does not throw when the start line is out of range (clamps into bounds)', () => {
    expect(() => selectionLineNumber(lines, { start: { line: 99, offset: 0 }, end: { line: 99, offset: 1 } })).not.toThrow();
    expect(selectionLineNumber(lines, { start: { line: 99, offset: 0 }, end: { line: 99, offset: 1 } })).toBe(3);
  });

  it('returns 0 for an empty diff', () => {
    expect(selectionLineNumber([], { start: { line: 0, offset: 0 }, end: { line: 0, offset: 1 } })).toBe(0);
  });
});

describe('linePinnedRole', () => {
  const pinned: PinnedDiffComment = {
    id: 'a',
    selection: { start: { line: 1, offset: 0 }, end: { line: 3, offset: 4 } },
    line: 2,
    selectedText: 'x',
    comment: 'c',
  };

  it('returns null outside the pinned range', () => {
    expect(linePinnedRole(0, pinned)).toBeNull();
    expect(linePinnedRole(4, pinned)).toBeNull();
  });

  it('returns "end" on the last line', () => {
    expect(linePinnedRole(3, pinned)).toBe('end');
  });

  it('returns "inside" on intermediate lines', () => {
    expect(linePinnedRole(1, pinned)).toBe('inside');
    expect(linePinnedRole(2, pinned)).toBe('inside');
  });

  it('returns "end" for a single-line pinned selection', () => {
    const single: PinnedDiffComment = { ...pinned, selection: { start: { line: 2, offset: 0 }, end: { line: 2, offset: 3 } } };
    expect(linePinnedRole(2, single)).toBe('end');
  });
});

describe('computeDiffCommentPopoverPosition', () => {
  const globalWithWindow = globalThis as { window?: { innerWidth: number; innerHeight: number } };
  const originalWindow = globalWithWindow.window;

  const withViewport = (width: number, height: number, run: () => void) => {
    globalWithWindow.window = { innerWidth: width, innerHeight: height };
    try {
      run();
    } finally {
      globalWithWindow.window = originalWindow;
    }
  };

  const rect = (partial: Partial<DOMRect>): DOMRect =>
    ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}), ...partial }) as DOMRect;

  it('places the popover below the anchor when it fits', () => {
    withViewport(1200, 800, () => {
      expect(computeDiffCommentPopoverPosition(rect({ left: 100, top: 100, bottom: 120 }))).toEqual({ top: 128, left: 100 });
    });
  });

  it('clamps to the right edge of the viewport', () => {
    withViewport(1000, 800, () => {
      // width 300, margin 12 → max left = 1000 - 300 - 12 = 688
      expect(computeDiffCommentPopoverPosition(rect({ left: 950, top: 100, bottom: 120 })).left).toBe(688);
    });
  });

  it('clamps to the left margin', () => {
    withViewport(1000, 800, () => {
      expect(computeDiffCommentPopoverPosition(rect({ left: 2, top: 100, bottom: 120 })).left).toBe(12);
    });
  });

  it('flips above the anchor when there is no room below', () => {
    withViewport(1000, 300, () => {
      // bottom 290 + 8 + 240 > 300 - 12 → flip: top = anchor.top - 240 - 8 = 40 - 248 = -208 → max(12, -208) = 12
      const result = computeDiffCommentPopoverPosition(rect({ left: 100, top: 40, bottom: 290 }));
      expect(result.top).toBe(12);
    });
  });

  it('flips above with a positive offset when there is room upward', () => {
    withViewport(1000, 500, () => {
      // bottom 480 + 8 + 240 > 488 → flip: top = 460 - 248 = 212
      expect(computeDiffCommentPopoverPosition(rect({ left: 100, top: 460, bottom: 480 })).top).toBe(212);
    });
  });
});

describe('isPrintableCommentKey', () => {
  const key = (partial: Partial<KeyboardEvent>): KeyboardEvent => partial as KeyboardEvent;

  it('rejects modifier combinations', () => {
    expect(isPrintableCommentKey(key({ key: 'a', metaKey: true }))).toBe(false);
    expect(isPrintableCommentKey(key({ key: 'a', ctrlKey: true }))).toBe(false);
    expect(isPrintableCommentKey(key({ key: 'a', altKey: true }))).toBe(false);
  });

  it('rejects control keys', () => {
    expect(isPrintableCommentKey(key({ key: 'Escape' }))).toBe(false);
    expect(isPrintableCommentKey(key({ key: 'Enter' }))).toBe(false);
    expect(isPrintableCommentKey(key({ key: 'Tab' }))).toBe(false);
  });

  it('rejects multi-character (non-printable) keys', () => {
    expect(isPrintableCommentKey(key({ key: 'ArrowLeft' }))).toBe(false);
    expect(isPrintableCommentKey(key({ key: 'Shift' }))).toBe(false);
    expect(isPrintableCommentKey(key({ key: 'Backspace' }))).toBe(false);
  });

  it('accepts single-character printable keys', () => {
    expect(isPrintableCommentKey(key({ key: 'a' }))).toBe(true);
    expect(isPrintableCommentKey(key({ key: '1' }))).toBe(true);
    expect(isPrintableCommentKey(key({ key: ' ' }))).toBe(true);
  });

  it('treats Shift + printable as printable (shift is not blocked)', () => {
    expect(isPrintableCommentKey(key({ key: 'A', shiftKey: true }))).toBe(true);
  });
});

import { expect, test } from 'bun:test';
import { doubleClickHistoryGlyph, historyGlyphClickPoint, inspectHistorySelection, measureHistoryGlyph } from './history-selection.mjs';

const geometry = {
  elementRect: { left: 10, top: 20, width: 1000, height: 24 },
  textRects: [{ left: 10, top: 20, width: 120, height: 24 }],
  viewport: { width: 1200, height: 800 },
};
test('native doubleclick uses the measured glyph instead of a wide paragraph center', () => {
  const point = historyGlyphClickPoint(geometry);
  expect(point.absolute).toEqual({ x: 70, y: 32 });
  expect(point.position).toEqual({ x: 60, y: 12 });
  const blockCenter = geometry.elementRect.left + geometry.elementRect.width / 2;
  expect(blockCenter).toBeGreaterThan(geometry.textRects[0].left + geometry.textRects[0].width);
  expect(point.absolute.x).toBeGreaterThan(geometry.textRects[0].left);
  expect(point.absolute.x).toBeLessThan(geometry.textRects[0].left + geometry.textRects[0].width);
});
test('multiline glyph geometry clips to the actual visible viewport and fails closed for unbounded/hidden geometry', () => {
  const point = historyGlyphClickPoint({
    ...geometry,
    elementRect: { left: -20, top: -30, width: 1000, height: 120 },
    textRects: [
      { left: 0, top: -30, width: 100, height: 20 },
      { left: -20, top: 10, width: 100, height: 20 },
    ],
  });
  expect(point.absolute).toEqual({ x: 40, y: 20 });
  expect(point.lineCount).toBe(2);
  expect(() => historyGlyphClickPoint({ ...geometry, textRects: Array.from({ length: 65 }, () => geometry.textRects[0]) })).toThrow('GEOMETRY_INVALID');
  expect(() => historyGlyphClickPoint({ ...geometry, textRects: [{ left: 10, top: 900, width: 100, height: 24 }] })).toThrow('NOT_VISIBLE');
  expect(() => historyGlyphClickPoint({ ...geometry, textRects: [{ left: NaN, top: 20, width: 100, height: 24 }] })).toThrow('GEOMETRY_INVALID');
});
test('driver measures after scrolling, verifies the public hit target, and dispatches native locator action only', async () => {
  const events: string[] = [];
  let point: any;
  const locator = {
    scrollIntoViewIfNeeded: async () => events.push('scroll'),
    isVisible: async () => true,
    evaluate: async (fn: Function, input: any) => {
      if (fn === measureHistoryGlyph) {
        events.push('measure');
        expect(input).toBe('HISTORY_INDEX_00001');
        return geometry;
      }
      expect(fn).toBe(inspectHistorySelection);
      events.push('inspect');
      return { hitContained: true, exactMessage: true };
    },
    dblclick: async (options: any) => {
      events.push('dblclick');
      point = options.position;
    },
  };
  await doubleClickHistoryGlyph(locator, 'HISTORY_INDEX_00001');
  expect(events).toEqual(['scroll', 'measure', 'inspect', 'dblclick', 'inspect']);
  expect(point).toEqual({ x: 60, y: 12 });
  let clicked = false;
  const error = await doubleClickHistoryGlyph(
    {
      ...locator,
      evaluate: async (fn: Function) => (fn === measureHistoryGlyph ? geometry : { hitContained: false, exactMessage: true }),
      dblclick: async () => {
        clicked = true;
      },
    },
    'HISTORY_INDEX_00001',
  ).catch((error) => error);
  expect(error.message).toBe('HISTORY_GLYPH_HIT_TARGET_MISMATCH');
  expect(error.historySelectionDiagnostic.geometry).toEqual(geometry);
  expect(error.historySelectionDiagnostic.before.hitContained).toBe(false);
  expect(clicked).toBe(false);
});

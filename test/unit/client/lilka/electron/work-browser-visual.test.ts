import { describe, expect, it } from 'bun:test';
import { modifierBitmask, parseKeyChord } from '@/client/lilka/electron/work-browser-interaction';
import { computeRgbaBitmapDiff } from '@/client/lilka/electron/work-browser-visual';

describe('work-browser visual diff and key chord helpers', () => {
  it('computes zero diff for identical RGBA bitmaps and highlights changed pixels', () => {
    const width = 4;
    const height = 4;
    const base = Buffer.alloc(width * height * 4, 100);
    const same = Buffer.from(base);

    const identical = computeRgbaBitmapDiff(base, same, width, height, 24);
    expect(identical.changedPixels).toBe(0);
    expect(identical.changedPercent).toBe(0);
    expect(identical.totalPixels).toBe(16);

    const modified = Buffer.from(base);
    // Change 2 pixels above threshold
    modified[0] = 250;
    modified[4] = 250;
    const diff = computeRgbaBitmapDiff(base, modified, width, height, 24);
    expect(diff.changedPixels).toBe(2);
    expect(diff.changedPercent).toBe(12.5);
    // First pixel should be highlighted in magenta (B=220, G=38, R=244, A=255)
    expect(diff.diffBitmap[0]).toBe(220);
    expect(diff.diffBitmap[1]).toBe(38);
    expect(diff.diffBitmap[2]).toBe(244);
  });

  it('parses Playwright key chords and modifier bitmasks accurately', () => {
    const chord = parseKeyChord('Meta+Shift+k');
    expect(chord.def.key).toBe('k');
    expect(chord.def.code).toBe('KeyK');
    expect(chord.modifiers).toEqual(['meta', 'shift']);
    expect(modifierBitmask(chord.modifiers)).toBe(12);

    const enter = parseKeyChord('Enter');
    expect(enter.def.keyCode).toBe(13);
    expect(enter.def.text).toBe('\r');

    const fnKey = parseKeyChord('Control+F5');
    expect(fnKey.def.key).toBe('F5');
    expect(fnKey.def.keyCode).toBe(116);
    expect(fnKey.modifiers).toEqual(['control']);
  });
});

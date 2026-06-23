import { describe, expect, it } from 'bun:test';
import { measureTextareaHeight, resolveTextareaMaxHeight, TEXTAREA_MAX_HEIGHT_PX, TEXTAREA_MIN_HEIGHT_PX } from '@/client/lilka/hooks/useAutoResizeTextarea';

describe('measureTextareaHeight', () => {
  it('clamps between min and max height', () => {
    expect(measureTextareaHeight(20, TEXTAREA_MIN_HEIGHT_PX, 120)).toBe(TEXTAREA_MIN_HEIGHT_PX);
    expect(measureTextareaHeight(80, TEXTAREA_MIN_HEIGHT_PX, 120)).toBe(80);
    expect(measureTextareaHeight(200, TEXTAREA_MIN_HEIGHT_PX, 120)).toBe(120);
  });
});

describe('resolveTextareaMaxHeight', () => {
  it('uses the smaller of viewport fraction and absolute cap', () => {
    expect(resolveTextareaMaxHeight(1000)).toBe(Math.min(300, TEXTAREA_MAX_HEIGHT_PX));
    expect(resolveTextareaMaxHeight(400)).toBe(120);
  });
});

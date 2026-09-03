import { describe, expect, it } from 'bun:test';
import { contextCompactionThreshold, resolveEffectiveContextWindow } from '@/server/lilka/messages/domain/services/context-window-policy';

describe('context window policy', () => {
  it('uses the smallest declared window and user cap', () => {
    expect(resolveEffectiveContextWindow(200_000, 150_000)).toBe(150_000);
    expect(resolveEffectiveContextWindow(8_192, 150_000)).toBe(8_192);
  });

  it('allows either source to establish the window and keeps unknown unbounded', () => {
    expect(resolveEffectiveContextWindow(null, 150_000)).toBe(150_000);
    expect(resolveEffectiveContextWindow(128_000, null)).toBe(128_000);
    expect(resolveEffectiveContextWindow(null, null)).toBeNull();
  });

  it('uses the shared seventy percent safety threshold', () => {
    expect(contextCompactionThreshold(150_000)).toBe(105_000);
  });
});

import { describe, expect, it } from 'bun:test';
import { motionDurations, motionEasings } from '@/client/lilka/components/motion/motion-tokens';

// Derived from spec RBUI-02 + T4 Done-when:
// Motion tokens are derived from the existing design tokens (tailwind transitionDuration
// and the --ease-* CSS custom properties). No magic values outside the token contract.

describe('motion durations', () => {
  it('match the tailwind transitionDuration tokens (fast/base/slow)', () => {
    expect(motionDurations.fast).toBe(120);
    expect(motionDurations.base).toBe(220);
    expect(motionDurations.slow).toBe(420);
  });

  it('expose durations as milliseconds numbers', () => {
    for (const value of Object.values(motionDurations)) {
      expect(typeof value).toBe('number');
      expect(Number.isFinite(value)).toBe(true);
    }
  });
});

describe('motion easings', () => {
  it('reference the design-system --ease-* custom properties, not hard-coded curves', () => {
    expect(motionEasings.out).toBe('var(--ease-out)');
    expect(motionEasings.inOut).toBe('var(--ease-in-out)');
    expect(motionEasings.spring).toBe('var(--ease-spring)');
  });
});

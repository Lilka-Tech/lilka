/**
 * Motion tokens derived from the existing design tokens.
 *
 * Durations mirror the tailwind `transitionDuration` scale
 * (`src/client/lilka/tailwind.config.ts`), expressed as milliseconds so motion
 * primitives can pass them to CSS transitions or `motion` without magic numbers.
 * Easings reference the design-system `--ease-*` custom properties, so the curve
 * is owned by the theme, never hard-coded here.
 */

export const motionDurations = {
  fast: 120,
  base: 220,
  slow: 420,
} as const;

export const motionEasings = {
  out: 'var(--ease-out)',
  inOut: 'var(--ease-in-out)',
  spring: 'var(--ease-spring)',
} as const;

export type MotionDuration = keyof typeof motionDurations;
export type MotionEasing = keyof typeof motionEasings;

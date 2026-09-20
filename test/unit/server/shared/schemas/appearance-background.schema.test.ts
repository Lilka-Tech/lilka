import { describe, expect, it } from 'bun:test';
import { AppearanceBackgroundDefinitionSchema } from '@/server/shared/schemas/appearance-schemas';

const base = {
  manifestVersion: '1.0' as const,
  colors: ['#8f46c7'],
  opacity: 0.3,
  scale: 24,
  intensity: 0.5,
  speed: 0.5,
  reactive: false,
};

describe('AppearanceBackgroundDefinitionSchema', () => {
  it.each([
    ['none', 'none', 'css'],
    ['dots', 'static', 'css'],
    ['grid', 'static', 'css'],
    ['lines', 'static', 'css'],
    ['noise', 'static', 'css'],
    ['gradient-flow', 'ambient', 'css'],
    ['aurora', 'ambient', 'css'],
    ['particles', 'ambient', 'canvas2d'],
  ] as const)('accepts the %s renderer contract', (effect, kind, renderer) => {
    expect(AppearanceBackgroundDefinitionSchema.safeParse({ ...base, effect, kind, renderer }).success).toBe(true);
  });

  it('accepts a reactive Canvas 2D orb', () => {
    expect(AppearanceBackgroundDefinitionSchema.safeParse({ ...base, effect: 'orb', kind: 'reactive', renderer: 'canvas2d', reactive: true }).success).toBe(
      true,
    );
  });

  it('accepts React Bits ambient and reactive contracts', () => {
    expect(
      AppearanceBackgroundDefinitionSchema.safeParse({ ...base, effect: 'rb-aurora', kind: 'ambient', renderer: 'react-bits' }).success,
    ).toBe(true);
    expect(
      AppearanceBackgroundDefinitionSchema.safeParse({
        ...base,
        effect: 'rb-ripple-grid',
        kind: 'reactive',
        renderer: 'react-bits',
        reactive: true,
      }).success,
    ).toBe(true);
  });

  it('rejects incompatible renderers and out-of-range controls', () => {
    expect(AppearanceBackgroundDefinitionSchema.safeParse({ ...base, effect: 'particles', kind: 'ambient', renderer: 'css' }).success).toBe(false);
    expect(AppearanceBackgroundDefinitionSchema.safeParse({ ...base, effect: 'dots', kind: 'static', renderer: 'css', opacity: 2 }).success).toBe(false);
  });

  it('rejects unknown manifest versions and non-reactive orbs', () => {
    expect(AppearanceBackgroundDefinitionSchema.safeParse({ ...base, manifestVersion: '2.0', effect: 'dots', kind: 'static', renderer: 'css' }).success).toBe(
      false,
    );
    expect(AppearanceBackgroundDefinitionSchema.safeParse({ ...base, effect: 'orb', kind: 'reactive', renderer: 'canvas2d' }).success).toBe(false);
  });
});

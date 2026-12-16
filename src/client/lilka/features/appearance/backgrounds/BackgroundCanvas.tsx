import type { CSSProperties } from 'react';
import { useConversationReadability } from '@/client/lilka/contexts/ConversationReadabilityContext';
import type { AppearanceBackgroundActivity, AppearanceBackgroundDefinition } from '@/server/shared/schemas/appearance-schemas';
import { useBackground } from './BackgroundContext';

/** Legacy preset identifiers stay readable, but all surfaces use static CSS. */
export const BACKGROUND_RENDERERS = Object.fromEntries(
  [
    'none',
    'dots',
    'grid',
    'lines',
    'noise',
    'gradient-flow',
    'aurora',
    'particles',
    'orb',
    'rb-aurora',
    'rb-soft-aurora',
    'rb-particles',
    'rb-plasma',
    'rb-grainient',
    'rb-light-rays',
    'rb-waves',
    'rb-threads',
    'rb-ripple-grid',
  ].map((effect) => [effect, 'css']),
) as Record<string, 'css'>;

type SurfaceVariant = {
  /** Multiplier applied to the preset scale. */
  scale: number;
  /** Multiplier applied to the preset opacity. */
  opacity: number;
  /** Rotates the color list so each surface leads with a different accent. */
  colorShift: number;
  /** Gradient origins, so ambient effects do not land on the same spot. */
  origin: [string, string];
};

/**
 * Each app surface interprets the active background differently. Without this
 * the same canvas is painted everywhere and every surface looks identical.
 */
export const SURFACE_BACKGROUND_VARIANTS: Record<string, SurfaceVariant> = {
  marketplace: { scale: 1.35, opacity: 1.08, colorShift: 1, origin: ['80% 18%', '18% 82%'] },
  console: { scale: 0.72, opacity: 0.82, colorShift: 2, origin: ['16% 84%', '84% 16%'] },
  settings: { scale: 1.6, opacity: 0.62, colorShift: 1, origin: ['50% 12%', '12% 50%'] },
  work: { scale: 0.9, opacity: 0.9, colorShift: 2, origin: ['24% 76%', '76% 24%'] },
  harness: { scale: 1.15, opacity: 0.88, colorShift: 1, origin: ['32% 80%', '80% 32%'] },
};

export function surfaceBackgroundDefinition(definition: AppearanceBackgroundDefinition, surface?: string): AppearanceBackgroundDefinition {
  const variant = surface ? SURFACE_BACKGROUND_VARIANTS[surface] : undefined;
  if (!variant) return definition;
  const colors =
    definition.colors.length > 1 ? [...definition.colors.slice(variant.colorShift), ...definition.colors.slice(0, variant.colorShift)] : definition.colors;
  return {
    ...definition,
    colors,
    scale: Math.min(128, Math.max(8, Math.round(definition.scale * variant.scale))),
    opacity: Math.min(1, Math.max(0, Number((definition.opacity * variant.opacity).toFixed(3)))),
  };
}

const NOISE_SVG_DATA_URI =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160' viewBox='0 0 160 160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3CfeComponentTransfer%3E%3CfeFuncR type='linear' slope='2.4' intercept='-0.7'/%3E%3CfeFuncG type='linear' slope='2.4' intercept='-0.7'/%3E%3CfeFuncB type='linear' slope='2.4' intercept='-0.7'/%3E%3C/feComponentTransfer%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

export function staticBackgroundStyle(definition: AppearanceBackgroundDefinition, surface?: string): CSSProperties {
  const color = definition.colors[0] ?? 'var(--lk-accent)';
  const secondary = definition.colors[1] ?? color;
  const alpha = `color-mix(in oklab, ${color} ${Math.round(definition.opacity * 100)}%, transparent)`;
  const size = `${definition.scale}px ${definition.scale}px`;
  const [firstOrigin, secondOrigin] = (surface && SURFACE_BACKGROUND_VARIANTS[surface]?.origin) || ['20% 20%', '85% 80%'];
  const base: CSSProperties = { position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', userSelect: 'none', zIndex: 0 };
  if (definition.effect === 'dots' || definition.effect === 'particles' || definition.effect === 'rb-particles')
    return { ...base, backgroundImage: `radial-gradient(circle at 1px 1px, ${alpha} 1px, transparent 1.5px)`, backgroundSize: size };
  if (definition.effect === 'grid' || definition.effect === 'rb-ripple-grid')
    return {
      ...base,
      backgroundImage: `linear-gradient(${alpha} 1px, transparent 1px), linear-gradient(90deg, ${alpha} 1px, transparent 1px)`,
      backgroundSize: size,
    };
  if (definition.effect === 'lines' || definition.effect === 'rb-threads' || definition.effect === 'rb-waves')
    return { ...base, backgroundImage: `linear-gradient(${alpha} 1px, transparent 1px)`, backgroundSize: size };
  if (definition.effect === 'noise') {
    const grainSize = `${Math.max(96, definition.scale)}px ${Math.max(96, definition.scale)}px`;
    const contrastOpacity = Math.min(0.42, Math.max(0.18, Number(definition.opacity.toFixed(3))));
    return {
      ...base,
      opacity: contrastOpacity,
      backgroundImage: NOISE_SVG_DATA_URI,
      backgroundRepeat: 'repeat',
      backgroundSize: grainSize,
    };
  }
  return {
    ...base,
    opacity: definition.opacity,
    backgroundImage: `radial-gradient(ellipse at ${firstOrigin}, ${color}, transparent 70%), radial-gradient(ellipse at ${secondOrigin}, ${secondary}, transparent 75%)`,
  };
}

export function BackgroundCanvas({
  definition,
  surface,
}: {
  definition?: AppearanceBackgroundDefinition;
  surface?: string;
  activity?: AppearanceBackgroundActivity;
} = {}) {
  const context = useBackground();
  const { preference } = useConversationReadability();
  const resolved = surfaceBackgroundDefinition(definition ?? context.background.definition, surface);
  if (resolved.effect === 'none' || preference.motion === 'off') return null;
  return (
    <div
      aria-hidden="true"
      data-background-effect={resolved.effect}
      data-background-surface={surface}
      data-background-renderer="css-static"
      style={staticBackgroundStyle(resolved, surface)}
    />
  );
}

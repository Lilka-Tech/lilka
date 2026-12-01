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

export function staticBackgroundStyle(definition: AppearanceBackgroundDefinition): CSSProperties {
  const color = definition.colors[0] ?? 'var(--lk-accent)';
  const secondary = definition.colors[1] ?? color;
  const alpha = `color-mix(in oklab, ${color} ${Math.round(definition.opacity * 100)}%, transparent)`;
  const size = `${definition.scale}px ${definition.scale}px`;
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
  if (definition.effect === 'noise')
    return {
      ...base,
      backgroundImage: `repeating-radial-gradient(circle at 20% 30%, ${alpha} 0 0.7px, transparent 0.8px 4px)`,
      backgroundSize: `${Math.max(12, definition.scale)}px ${Math.max(12, definition.scale)}px`,
    };
  return {
    ...base,
    opacity: definition.opacity,
    backgroundImage: `radial-gradient(ellipse at 20% 20%, ${color}, transparent 70%), radial-gradient(ellipse at 85% 80%, ${secondary}, transparent 75%)`,
  };
}

export function BackgroundCanvas({ definition }: { definition?: AppearanceBackgroundDefinition; activity?: AppearanceBackgroundActivity } = {}) {
  const context = useBackground();
  const { preference } = useConversationReadability();
  const resolved = definition ?? context.background.definition;
  if (resolved.effect === 'none' || preference.motion === 'off') return null;
  return <div aria-hidden="true" data-background-effect={resolved.effect} data-background-renderer="css-static" style={staticBackgroundStyle(resolved)} />;
}

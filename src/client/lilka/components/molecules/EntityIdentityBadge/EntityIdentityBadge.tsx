import type { CSSProperties } from 'react';

export type EntityIdentityKind = 'agent' | 'agency';
export type EntityIdentityBadgeSize = 'xs' | 'sm' | 'md' | 'lg';

export interface EntityIdentityBadgeProps {
  kind: EntityIdentityKind;
  name: string;
  emoji?: string | null;
  size?: EntityIdentityBadgeSize;
  title?: string;
  style?: CSSProperties;
}

const SIZE_MAP: Record<EntityIdentityBadgeSize, { box: number; radius: number; font: number }> = {
  xs: { box: 14, radius: 3, font: 8 },
  sm: { box: 26, radius: 5, font: 12 },
  md: { box: 32, radius: 7, font: 14 },
  lg: { box: 44, radius: 10, font: 20 },
};

export function entityIdentityColor(kind: EntityIdentityKind): { background: string; foreground: string; border: string } {
  if (kind === 'agency') {
    return {
      background: 'oklch(0.9 0.08 185)',
      foreground: 'oklch(0.36 0.12 185)',
      border: 'oklch(0.78 0.1 185)',
    };
  }
  return {
    background: 'oklch(0.9 0.08 285)',
    foreground: 'oklch(0.38 0.14 285)',
    border: 'oklch(0.78 0.1 285)',
  };
}

export function entityIdentityLabel(name: string, emoji?: string | null): string {
  const trimmedEmoji = emoji?.trim();
  if (trimmedEmoji) return [...trimmedEmoji][0] ?? trimmedEmoji;
  const words = name.trim().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return 'L';
  const first = [...(words[0] ?? '')][0] ?? '';
  const second = [...(words[1] ?? '')][0] ?? '';
  return `${first}${second || [...(words[0] ?? '')][1] || ''}`.toUpperCase();
}

export function EntityIdentityBadge({ kind, name, emoji, size = 'sm', title, style }: EntityIdentityBadgeProps) {
  const dimensions = SIZE_MAP[size];
  const color = entityIdentityColor(kind);
  const label = entityIdentityLabel(name, emoji);
  const isEmoji = Boolean(emoji?.trim());

  return (
    <span
      role="img"
      aria-label={title ?? `${kind === 'agency' ? 'Agência' : 'Agente'} ${name}`}
      title={title}
      style={{
        width: dimensions.box,
        height: dimensions.box,
        borderRadius: dimensions.radius,
        background: color.background,
        color: color.foreground,
        border: `1px solid ${color.border}`,
        display: 'inline-grid',
        placeItems: 'center',
        flexShrink: 0,
        fontSize: isEmoji ? Math.round(dimensions.font * 1.15) : dimensions.font,
        fontWeight: 800,
        lineHeight: 1,
        fontFamily: isEmoji ? 'var(--lk-ff)' : 'var(--lk-ff-mono)',
        textTransform: isEmoji ? 'none' : 'uppercase',
        ...style,
      }}
    >
      {label}
    </span>
  );
}

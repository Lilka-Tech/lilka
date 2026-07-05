import type { CSSProperties } from 'react';

export type EntityIdentityKind = 'agent' | 'agency';
export type EntityIdentityBadgeSize = 'xs' | 'sm' | 'md' | 'lg';

export interface EntityIdentityBadgeProps {
  kind: EntityIdentityKind;
  name: string;
  icon?: string | null;
  image?: string | null;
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

const ENTITY_KIND_LABEL: Record<EntityIdentityKind, string> = {
  agent: 'Agente',
  agency: 'Agência',
};

const EMPTY_ENTITY_NAME = 'sem nome';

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

function firstGrapheme(value: string): string {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const [segment] = segmenter.segment(value);
    return segment?.segment ?? '';
  }

  return [...value][0] ?? '';
}

function normalizeEntityName(name: string): string {
  return name.trim().replace(/\s+/gu, ' ');
}

export function entityIdentityLabel(name: string, icon?: string | null): string {
  const trimmedIcon = icon?.trim();
  if (trimmedIcon) return firstGrapheme(trimmedIcon) || trimmedIcon;
  const words = normalizeEntityName(name).split(/\s+/u).filter(Boolean);
  if (words.length === 0) return 'L';
  const first = firstGrapheme(words[0] ?? '');
  const second = firstGrapheme(words[1] ?? '');
  const fallbackSecond = firstGrapheme((words[0] ?? '').slice(first.length));
  return `${first}${second || fallbackSecond}`.toLocaleUpperCase('pt-BR');
}

export function EntityIdentityBadge({ kind, name, icon, image, size = 'sm', title, style }: EntityIdentityBadgeProps) {
  const dimensions = SIZE_MAP[size];
  const color = entityIdentityColor(kind);
  const label = entityIdentityLabel(name, icon);
  const isIcon = Boolean(icon?.trim());
  const displayName = normalizeEntityName(name) || EMPTY_ENTITY_NAME;
  const accessibleLabel = title ?? `${ENTITY_KIND_LABEL[kind]} ${displayName}`;

  return (
    <span
      role="img"
      aria-label={accessibleLabel}
      title={title ?? displayName}
      style={{
        width: dimensions.box,
        height: dimensions.box,
        minWidth: dimensions.box,
        minHeight: dimensions.box,
        borderRadius: dimensions.radius,
        background: color.background,
        color: color.foreground,
        border: `1px solid ${color.border}`,
        display: 'inline-grid',
        placeItems: 'center',
        flexShrink: 0,
        overflow: 'hidden',
        fontSize: isIcon ? Math.round(dimensions.font * 1.15) : dimensions.font,
        fontWeight: 800,
        lineHeight: 1,
        fontFamily: isIcon ? 'var(--lk-ff)' : 'var(--lk-ff-mono)',
        textTransform: isIcon ? 'none' : 'uppercase',
        userSelect: 'none',
        ...style,
      }}
    >
      {label}
    </span>
  );
}

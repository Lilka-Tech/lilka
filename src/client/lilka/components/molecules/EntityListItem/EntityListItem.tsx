import type { CSSProperties } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { t as uiText } from '@/client/lilka/i18n';
import { cn } from '@/client/lilka/lib/utils';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

export interface EntityListItemProps {
  fallbackIcon?: IconName;
  showAvatar?: boolean;
  name: string;
  /** Short uppercase entity kind, e.g. "AGENTE" — distinguishes these rows from chat history. */
  typeLabel?: string;
  meta?: string;
  active?: boolean;
  onClick: () => void | Promise<void>;
}

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '8px 10px',
  borderRadius: 8,
  cursor: 'pointer',
  width: '100%',
  minWidth: 0,
  minHeight: 44,
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
  transition: 'background 0.12s, border-color 0.12s',
};

const avatarStyle: CSSProperties = {
  flexShrink: 0,
  width: 30,
  height: 30,
  borderRadius: 8,
  display: 'grid',
  placeItems: 'center',
  fontSize: 15,
  lineHeight: 1,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
};

const nameStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const typeTagStyle: CSSProperties = {
  fontSize: 9.5,
  fontWeight: 700,
  letterSpacing: 0.6,
  textTransform: 'uppercase',
  color: 'var(--lk-fg-4)',
  flexShrink: 0,
  maxWidth: '42%',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const metaStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
};

function normalizeEntityText(value: string | undefined, fallback: string): string {
  const normalized = value?.trim().replace(/\s+/gu, ' ');
  return normalized || fallback;
}

/**
 * EntityListItem — a card-like row for agents/agencies/projects. Uses a boxed
 * avatar plus an explicit uppercase type tag so entity lists are not mistaken
 * for conversation history (which renders via `ConvItem`).
 */
export function EntityListItem({ fallbackIcon, showAvatar = true, name, typeLabel, meta, active = false, onClick }: EntityListItemProps) {
  const reduced = useReducedMotion();
  const safeName = normalizeEntityText(name, uiText('components.unnamed.item.74e927'));
  const safeTypeLabel = typeLabel ? normalizeEntityText(typeLabel, '') : '';
  const safeMeta = meta ? normalizeEntityText(meta, '') : '';
  const selectedLabel = active ? ', selecionado' : '';

  return (
    <button
      type="button"
      onClick={() => void onClick()}
      aria-current={active ? 'true' : undefined}
      aria-label={`${safeTypeLabel ? `${safeTypeLabel}: ` : ''}${safeName}${safeMeta ? `, ${safeMeta}` : ''}${selectedLabel}`}
      title={`${safeName}${safeMeta ? ` · ${safeMeta}` : ''}`}
      data-motion={reduced ? 'reduce' : 'full'}
      className={cn(!reduced && 'lk-row-motion')}
      style={{
        ...rowStyle,
        transition: reduced ? 'none' : undefined,
        background: active ? 'var(--lk-accent-soft)' : 'transparent',
        border: `1px solid ${active ? 'var(--lk-accent)' : 'transparent'}`,
        color: active ? 'var(--lk-accent)' : 'var(--lk-fg)',
      }}
    >
      {showAvatar && (
        <span style={avatarStyle} aria-hidden="true">
          {<Icon name={fallbackIcon ?? 'File'} size="sm" />}
        </span>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <Inline gap={6} align="baseline" style={{ minWidth: 0 }}>
          <Text as="span" size={13} weight={600} leading={1.35} style={{ ...nameStyle, flex: 1, minWidth: 0 }}>{safeName}</Text>
          {safeTypeLabel && <span style={typeTagStyle}>{safeTypeLabel}</span>}
        </Inline>
        {safeMeta && <Text as="div" size={11} tone="muted" style={metaStyle}>{safeMeta}</Text>}
      </div>
    </button>
  );
}

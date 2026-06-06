import type { CSSProperties } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';

export interface EntityListItemProps {
  emoji?: string | null;
  fallbackEmoji: string;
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
  fontSize: 13,
  fontWeight: 600,
  lineHeight: 1.35,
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
  fontSize: 11,
  color: 'var(--lk-fg-3)',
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
export function EntityListItem({ emoji, fallbackEmoji, fallbackIcon, showAvatar = true, name, typeLabel, meta, active = false, onClick }: EntityListItemProps) {
  const safeName = normalizeEntityText(name, 'Item sem nome');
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
      style={{
        ...rowStyle,
        background: active ? 'var(--lk-accent-soft)' : 'transparent',
        border: `1px solid ${active ? 'var(--lk-accent)' : 'transparent'}`,
        color: active ? 'var(--lk-accent)' : 'var(--lk-fg)',
      }}
    >
      {showAvatar && (
        <span style={avatarStyle} aria-hidden="true">
          {emoji || (fallbackIcon ? <Icon name={fallbackIcon} size="sm" /> : fallbackEmoji)}
        </span>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
          <span style={{ ...nameStyle, flex: 1, minWidth: 0 }}>{safeName}</span>
          {safeTypeLabel && <span style={typeTagStyle}>{safeTypeLabel}</span>}
        </div>
        {safeMeta && <div style={metaStyle}>{safeMeta}</div>}
      </div>
    </button>
  );
}

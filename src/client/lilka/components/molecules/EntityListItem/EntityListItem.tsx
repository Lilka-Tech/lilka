import type { CSSProperties } from 'react';

export interface EntityListItemProps {
  emoji?: string | null;
  fallbackEmoji: string;
  name: string;
  /** Short uppercase entity kind, e.g. "AGENTE" — distinguishes these rows from chat history. */
  typeLabel: string;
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
};

const metaStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
};

/**
 * EntityListItem — a card-like row for agents/agencies/projects. Uses a boxed
 * avatar plus an explicit uppercase type tag so entity lists are not mistaken
 * for conversation history (which renders via `ConvItem`).
 */
export function EntityListItem({ emoji, fallbackEmoji, name, typeLabel, meta, active = false, onClick }: EntityListItemProps) {
  return (
    <button
      type="button"
      onClick={() => void onClick()}
      aria-current={active ? 'true' : undefined}
      title={name}
      style={{
        ...rowStyle,
        background: active ? 'var(--lk-accent-soft)' : 'transparent',
        border: `1px solid ${active ? 'var(--lk-accent)' : 'transparent'}`,
        color: active ? 'var(--lk-accent)' : 'var(--lk-fg)',
      }}
    >
      <span style={avatarStyle}>{emoji || fallbackEmoji}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
          <span style={{ ...nameStyle, flex: 1, minWidth: 0 }}>{name}</span>
          <span style={typeTagStyle}>{typeLabel}</span>
        </div>
        {meta && <div style={metaStyle}>{meta}</div>}
      </div>
    </button>
  );
}

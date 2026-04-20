import { Icon } from '../../atoms/Icon';

export type ConvItemKind = 'agent' | 'agency';

export interface ConvItemProps {
  /** Conversation id (kept on props for parent click delegation). */
  id: string;
  /** Conversation title (single line, truncated). */
  title: string;
  /** Subtitle prefix — agent or agency display name. */
  agentOrAgencyName: string;
  /** Subtitle suffix — relative timestamp ("agora", "há 2h", "ontem"). */
  when: string;
  /** Determines which leading icon (Agency vs Agents) and tint to render. */
  kind: ConvItemKind;
  /** Highlights the row as the currently open conversation. */
  active?: boolean;
  onClick?: () => void;
}

/**
 * ConvItem — sidebar row for a single conversation.
 * Mirrors mock `ConvItem` (chat-mode.jsx:124-144).
 */
export function ConvItem({ id, title, agentOrAgencyName, when, kind, active = false, onClick }: ConvItemProps) {
  const iconBg = kind === 'agency' ? 'var(--lk-accent-soft)' : 'var(--lk-bg-3)';
  const iconFg = kind === 'agency' ? 'var(--lk-accent)' : 'var(--lk-fg-3)';

  return (
    <button
      type="button"
      data-conv-id={id}
      onClick={onClick}
      style={{
        display: 'flex',
        gap: 8,
        padding: '7px 8px',
        borderRadius: 5,
        border: 0,
        background: active ? 'var(--lk-panel)' : 'transparent',
        boxShadow: active ? 'var(--lk-sh-1)' : 'none',
        cursor: 'pointer',
        textAlign: 'left',
        alignItems: 'flex-start',
        width: '100%',
      }}
    >
      <div
        style={{
          width: 14,
          height: 14,
          borderRadius: 3,
          marginTop: 2,
          background: iconBg,
          color: iconFg,
          display: 'grid',
          placeItems: 'center',
          flexShrink: 0,
        }}
      >
        <Icon name={kind === 'agency' ? 'Agency' : 'Agents'} size="sm" style={{ width: 10, height: 10 }} />
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: 12,
            fontWeight: active ? 600 : 500,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {title}
        </div>
        <div
          style={{
            fontSize: 10.5,
            color: 'var(--lk-fg-3)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {agentOrAgencyName} · {when}
        </div>
      </div>
    </button>
  );
}

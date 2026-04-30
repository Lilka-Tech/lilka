import { EntityIdentityBadge } from '../EntityIdentityBadge';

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
  emoji?: string | null;
  /** Highlights the row as the currently open conversation. */
  active?: boolean;
  onClick?: () => void;
}

/**
 * ConvItem — sidebar row for a single conversation.
 * Mirrors mock `ConvItem` (chat-mode.jsx:124-144).
 */
export function ConvItem({ id, title, agentOrAgencyName, when, kind, emoji, active = false, onClick }: ConvItemProps) {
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
      <EntityIdentityBadge kind={kind} name={agentOrAgencyName} emoji={emoji} size="xs" style={{ marginTop: 2 }} />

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

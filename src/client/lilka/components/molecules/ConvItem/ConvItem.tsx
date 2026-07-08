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
  /** Muted hint shown in the subtitle (e.g. "Vazia", "Meta"). */
  statusHint?: string | null;
  /** De-emphasize rows that look like placeholders. */
  muted?: boolean;
  onClick?: () => void;
}

/**
 * ConvItem — sidebar row for a single conversation.
 * Mirrors mock `ConvItem` (chat-mode.jsx:124-144).
 */
export function ConvItem({ id, title, agentOrAgencyName, when, kind, emoji, active = false, statusHint = null, muted = false, onClick }: ConvItemProps) {
  const safeTitle = title.trim() || 'Conversa sem título';
  const safeName = agentOrAgencyName.trim() || (kind === 'agency' ? 'Agência sem nome' : 'Agente sem nome');
  const safeWhen = when.trim() || 'sem atualização';
  const subtitleParts = [safeName, statusHint, safeWhen].filter(Boolean);
  const subtitle = subtitleParts.join(' · ');
  const badgeName = kind === 'agency' ? safeName : safeTitle;
  const stateLabel = active ? ', conversa atual' : '';

  return (
    <button
      type="button"
      data-conv-id={id}
      onClick={onClick}
      aria-current={active ? 'true' : undefined}
      aria-label={`${safeTitle}, atualizado ${safeWhen}${stateLabel}`}
      title={`${safeTitle} · ${subtitle}`}
      style={{
        display: 'flex',
        gap: 8,
        padding: '8px 8px',
        borderRadius: 5,
        border: 0,
        background: active ? 'var(--lk-panel)' : 'transparent',
        boxShadow: active ? 'var(--lk-sh-1)' : 'none',
        opacity: muted && !active ? 0.72 : 1,
        cursor: 'pointer',
        textAlign: 'left',
        alignItems: 'flex-start',
        width: '100%',
        minWidth: 0,
        minHeight: 44,
        color: 'inherit',
        font: 'inherit',
      }}
    >
      <EntityIdentityBadge kind={kind} name={badgeName} emoji={kind === 'agency' ? emoji : null} size="xs" style={{ marginTop: 2 }} />

      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: 12,
            fontWeight: active ? 600 : muted ? 500 : 500,
            fontStyle: muted && !active ? 'italic' : 'normal',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {safeTitle}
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
          {subtitle}
        </div>
      </div>
    </button>
  );
}

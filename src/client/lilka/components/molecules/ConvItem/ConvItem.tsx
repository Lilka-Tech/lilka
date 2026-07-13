export type ConvItemKind = 'agent' | 'agency';

export interface ConvItemProps {
  /** Conversation id (kept on props for parent click delegation). */
  id: string;
  /** Conversation title (single line, truncated). */
  title: string;
  /** Conversation kind (kept for parent styling/context; not rendered here). */
  kind: ConvItemKind;
  /** Highlights the row as the currently open conversation. */
  active?: boolean;
  /** De-emphasize rows that look like placeholders. */
  muted?: boolean;
  onClick?: () => void;
}

/**
 * ConvItem — minimal sidebar row for a single conversation.
 * Renders only the conversation title; the kind indicator lives in the
 * parent list (`ConversationKindBadge`) to the right of the row.
 */
export function ConvItem({ id, title, active = false, muted = false, onClick }: ConvItemProps) {
  const safeTitle = title.trim() || 'Conversa sem título';
  const stateLabel = active ? ', conversa atual' : '';

  return (
    <button
      type="button"
      data-conv-id={id}
      onClick={onClick}
      aria-current={active ? 'true' : undefined}
      aria-label={`${safeTitle}${stateLabel}`}
      title={safeTitle}
      style={{
        display: 'flex',
        alignItems: 'center',
        padding: '7px 8px',
        borderRadius: 5,
        border: 0,
        background: active ? 'var(--lk-panel)' : 'transparent',
        boxShadow: active ? 'var(--lk-sh-1)' : 'none',
        opacity: muted && !active ? 0.72 : 1,
        cursor: 'pointer',
        textAlign: 'left',
        width: '100%',
        minWidth: 0,
        minHeight: 34,
        color: 'inherit',
        font: 'inherit',
      }}
    >
      <span
        style={{
          flex: 1,
          minWidth: 0,
          fontSize: 12,
          fontWeight: active ? 600 : 500,
          fontStyle: muted && !active ? 'italic' : 'normal',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {safeTitle}
      </span>
    </button>
  );
}

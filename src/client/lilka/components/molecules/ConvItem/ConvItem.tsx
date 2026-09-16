import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';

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
  generating?: boolean;
  unread?: boolean;
  /** De-emphasize rows that look like placeholders. */
  muted?: boolean;
  /** Branch name when the conversation runs in a managed worktree; shows a Git icon. */
  worktreeBranch?: string | null;
  onClick?: () => void;
}

/**
 * ConvItem — minimal sidebar row for a single conversation.
 * Renders the conversation title and, when the conversation runs in a managed
 * worktree, a leading Git-branch icon with the branch name in the tooltip.
 */
export function ConvItem({ id, title, active = false, generating = false, unread = false, muted = false, worktreeBranch = null, onClick }: ConvItemProps) {
  const safeTitle = title.trim() || uiText('components.untitled.conversation.2c1f01');
  const inWorktree = Boolean(worktreeBranch);
  const worktreeLabel = inWorktree ? `worktree: ${worktreeBranch}` : '';
  const stateLabel = active ? uiText('components.current.conversation.7eaae3') : '';
  const activityLabel = generating ? uiText('chat.generatingReply') : unread ? uiText('chat.unreadReply') : '';
  const ariaLabel = `${safeTitle}${inWorktree ? `, ${worktreeLabel}` : ''}${stateLabel}${activityLabel ? `, ${activityLabel}` : ''}`;

  return (
    <button
      type="button"
      data-conv-id={id}
      onClick={onClick}
      aria-current={active ? 'true' : undefined}
      aria-label={ariaLabel}
      title={inWorktree ? `${safeTitle} · ${worktreeLabel}` : safeTitle}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '7px 8px',
        borderRadius: 5,
        border: 0,
        background: 'transparent',
        boxShadow: 'none',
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
      {inWorktree ? <Icon name="Branch" size="sm" aria-hidden style={{ flexShrink: 0, color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} /> : null}
      <span
        style={{
          flex: 1,
          minWidth: 0,
          fontSize: 12,
          fontWeight: active || unread ? 600 : 500,
          fontStyle: muted && !active ? 'italic' : 'normal',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {safeTitle}
      </span>
      {activityLabel && (
        <span className="lk-conversation-status" data-generating={generating} data-unread={!generating && unread} title={activityLabel} aria-hidden="true">
          <span className="lk-conversation-status__dot" aria-hidden />
        </span>
      )}
    </button>
  );
}

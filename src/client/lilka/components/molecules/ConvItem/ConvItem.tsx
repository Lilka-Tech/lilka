import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { t as uiText } from '@/client/lilka/i18n';
import { cn } from '@/client/lilka/lib/utils';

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
  /** Rail mode: icon-only row; title stays in tooltip/aria-label. */
  rail?: boolean;
  onClick?: () => void;
}

/**
 * ConvItem — minimal sidebar row for a single conversation.
 * Renders the conversation title and, when the conversation runs in a managed
 * worktree, a leading Git-branch icon with the branch name in the tooltip.
 * In {@link ConvItemProps.rail} mode it collapses to a centered dot that keeps
 * the full label in its tooltip/aria-label so the narrow rail stays scannable.
 */
export function ConvItem({
  id,
  title,
  kind,
  active = false,
  generating = false,
  unread = false,
  muted = false,
  worktreeBranch = null,
  rail = false,
  onClick,
}: ConvItemProps) {
  const reduced = useReducedMotion();
  const safeTitle = title.trim() || uiText('components.untitled.conversation.2c1f01');
  const inWorktree = Boolean(worktreeBranch);
  const worktreeLabel = inWorktree ? `worktree: ${worktreeBranch}` : '';
  const stateLabel = active ? uiText('components.current.conversation.7eaae3') : '';
  const activityLabel = generating ? uiText('chat.generatingReply') : unread ? uiText('chat.unreadReply') : '';
  const ariaLabel = `${safeTitle}${inWorktree ? `, ${worktreeLabel}` : ''}${stateLabel}${activityLabel ? `, ${activityLabel}` : ''}`;

  if (rail) {
    return (
      <button
        type="button"
        data-conv-id={id}
        className={cn('lk-conv-item lk-conv-item--rail', !reduced && 'lk-row-motion')}
        data-motion={reduced ? 'reduce' : 'full'}
        onClick={onClick}
        aria-current={active ? 'true' : undefined}
        aria-label={ariaLabel}
        title={inWorktree ? `${safeTitle} · ${worktreeLabel}` : safeTitle}
        data-active={active ? 'true' : undefined}
        data-muted={muted && !active ? 'true' : undefined}
        data-kind={inWorktree ? 'worktree' : kind}
      >
        <Icon
          name={inWorktree ? 'Branch' : kind === 'agency' ? 'Agency' : 'Chat'}
          size="sm"
          aria-hidden
          style={{
            color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
            opacity: muted && !active ? 0.55 : 1,
          }}
        />
        {activityLabel && (
          <span
            className="lk-conversation-status lk-conv-item__rail-status"
            data-generating={generating}
            data-unread={!generating && unread}
            title={activityLabel}
            aria-hidden="true"
          >
            <span className="lk-conversation-status__dot" aria-hidden />
          </span>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      data-conv-id={id}
      onClick={onClick}
      aria-current={active ? 'true' : undefined}
      aria-label={ariaLabel}
      title={inWorktree ? `${safeTitle} · ${worktreeLabel}` : safeTitle}
      data-motion={reduced ? 'reduce' : 'full'}
      className={cn(!reduced && 'lk-row-motion')}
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
      <Text
        as="span"
        className="lk-conv-item__title"
        size={12}
        weight={active || unread ? 600 : 500}
        style={{
          flex: 1,
          minWidth: 0,
          fontStyle: muted && !active ? 'italic' : 'normal',
        }}
      >
        {safeTitle}
      </Text>
      {activityLabel && (
        <span className="lk-conversation-status" data-generating={generating} data-unread={!generating && unread} title={activityLabel} aria-hidden="true">
          <span className="lk-conversation-status__dot" aria-hidden />
        </span>
      )}
    </button>
  );
}

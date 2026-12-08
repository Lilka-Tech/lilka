import { memo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { conversationReadabilityStyle, useConversationReadability } from '@/client/lilka/contexts/ConversationReadabilityContext';
import { formatDate, t as uiText } from '@/client/lilka/i18n';
import { MessageContent, type RenderableMessageContent } from '../MessageContent';
import styles from './UserMsg.module.css';

export interface UserMsgProps {
  /** Message body. Plain text — no markdown rendering for user messages. */
  text: RenderableMessageContent;
  /** Author display name, surfaced on hover so shared harnesses show who sent it. No avatar/photo. */
  authorName?: string | null;
  /** When the message was sent; shown on hover. */
  createdAt?: string | Date;
  /** Plain-text body used to seed the inline editor. */
  editableText?: string;
  /** Edits the message: truncates everything after it and resends the new text. */
  onEdit?: (nextText: string) => void | Promise<void>;
}

function formatSentAt(value: string | Date | undefined): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return formatDate(date, { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * UserMsg — right-aligned user message with a contrasting background and border.
 * On hover it reveals copy/edit actions
 * and the sent time. Editing truncates everything after this message and resends
 * the edited text (handled by the parent via onEdit).
 */
export const UserMsg = memo(function UserMsg({ text, authorName, createdAt, editableText, onEdit }: UserMsgProps) {
  const readability = conversationReadabilityStyle(useConversationReadability().preference);
  const author = authorName?.trim() || null;
  const [hovered, setHovered] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const sentAt = formatSentAt(createdAt);
  const seed = editableText ?? (typeof text === 'string' ? text : '');

  const startEdit = () => {
    setDraft(seed);
    setEditing(true);
  };
  const cancelEdit = () => {
    setEditing(false);
    setDraft('');
  };
  const submitEdit = async () => {
    const next = draft.trim();
    if (!next || !onEdit) {
      cancelEdit();
      return;
    }
    setSaving(true);
    try {
      await onEdit(next);
      setEditing(false);
      setDraft('');
    } finally {
      setSaving(false);
    }
  };
  const copy = () => {
    void navigator.clipboard?.writeText(seed).catch(() => undefined);
  };

  return (
    <article
      aria-label={author ? uiText('components.user.message.by.author.3f1a2b', { author }) : uiText('components.user.message.a2dafa')}
      title={author ?? undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      className={styles.message}
      style={readability}
    >
      <Stack gap={4} align="end" className={styles.body}>
        {editing ? (
          <Stack gap={6} className={styles.editor}>
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault();
                  void submitEdit();
                }
                if (event.key === 'Escape') {
                  event.preventDefault();
                  cancelEdit();
                }
              }}
              rows={Math.min(10, Math.max(2, draft.split('\n').length))}
              aria-label={uiText('chat.edit.2b5f23')}
              className={styles.editorInput}
            />
            <Inline gap={6} align="stretch" justify="end">
              <Button type="button" variant="ghost" size="sm" onClick={cancelEdit} disabled={saving}>
                {uiText('components.cancel.c111e0')}
              </Button>
              <Button type="button" size="sm" onClick={() => void submitEdit()} disabled={saving || !draft.trim()}>
                {saving ? uiText('common.saving') : uiText('chat.send.a91a95')}
              </Button>
            </Inline>
          </Stack>
        ) : (
          <div className={styles.bubble} dir="auto">
            <MessageContent content={text} />
          </div>
        )}

        {!editing && (
          <Inline gap={6} align="center" className={styles.actions} style={{ opacity: hovered ? 1 : 0, pointerEvents: hovered ? 'auto' : 'none' }}>
            {sentAt && <span className={styles.sentAt}>{sentAt}</span>}
            <button
              type="button"
              className={styles.actionButton}
              onClick={copy}
              aria-label={uiText('components.copy.885410')}
              title={uiText('components.copy.885410')}
            >
              <Icon name="Copy" size="sm" className={styles.actionIcon} />
            </button>
            {onEdit && (
              <button
                type="button"
                className={styles.actionButton}
                onClick={startEdit}
                aria-label={uiText('chat.edit.2b5f23')}
                title={uiText('chat.edit.2b5f23')}
              >
                <Icon name="Pencil" size="sm" className={styles.actionIcon} />
              </button>
            )}
          </Inline>
        )}
      </Stack>
    </article>
  );
});

import { memo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { conversationReadabilityStyle, useConversationReadability } from '@/client/lilka/contexts/ConversationReadabilityContext';
import { formatDate, t as uiText } from '@/client/lilka/i18n';
import { MessageContent, type RenderableMessageContent } from '../MessageContent';

export interface UserMsgProps {
  /** Message body. Plain text — no markdown rendering for user messages. */
  text: RenderableMessageContent;
  /** Two-letter author initials rendered in the right-side avatar circle. */
  authorInitials?: string;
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

const actionButtonStyle: React.CSSProperties = {
  display: 'inline-grid',
  placeItems: 'center',
  width: 24,
  height: 24,
  padding: 0,
  border: 0,
  borderRadius: 6,
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  cursor: 'pointer',
};

/**
 * UserMsg — right-aligned user message. Rendered inline (no bubble/border) so it
 * reads naturally within the conversation. On hover it reveals copy/edit actions
 * and the sent time. Editing truncates everything after this message and resends
 * the edited text (handled by the parent via onEdit).
 */
export const UserMsg = memo(function UserMsg({ text, authorInitials = 'YN', createdAt, editableText, onEdit }: UserMsgProps) {
  const readability = conversationReadabilityStyle(useConversationReadability().preference);
  const initials = authorInitials.trim().slice(0, 2).toUpperCase() || 'YN';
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
      aria-label={uiText('components.user.message.a2dafa')}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      style={{ ...readability, display: 'flex', gap: 12, alignSelf: 'flex-end', maxWidth: 'min(85%, 72ch)', minWidth: 0 }}
    >
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
        {editing ? (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 6 }}>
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
              style={{
                width: '100%',
                boxSizing: 'border-box',
                resize: 'vertical',
                padding: '8px 12px',
                borderRadius: 10,
                border: '1px solid var(--lk-accent)',
                background: 'var(--lk-bg-2)',
                color: 'var(--lk-fg)',
                fontFamily: 'inherit',
                fontSize: 'var(--lk-chat-font-size, 13.5px)',
                lineHeight: 1.6,
                outline: 'none',
              }}
            />
            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
              <button type="button" className="lk-btn lk-ghost lk-sm" onClick={cancelEdit} disabled={saving}>
                {uiText('components.cancel.c111e0')}
              </button>
              <button type="button" className="lk-btn lk-sm" onClick={() => void submitEdit()} disabled={saving || !draft.trim()}>
                {saving ? uiText('common.saving') : uiText('chat.send.a91a95')}
              </button>
            </div>
          </div>
        ) : (
          <div
            style={{
              fontSize: 'var(--lk-chat-font-size, 13.5px)',
              lineHeight: 1.6,
              padding: 'var(--lk-chat-user-padding, 8px 14px)',
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
              wordBreak: 'break-word',
              textAlign: 'left',
              alignSelf: 'flex-end',
              maxWidth: '100%',
              // Borderless, translucent highlight: keeps the message subtly set
              // apart from the background without a hard bordered bubble.
              background: 'color-mix(in oklab, var(--lk-fg) 8%, transparent)',
              borderRadius: 14,
              color: 'var(--lk-fg)',
            }}
            dir="auto"
          >
            <MessageContent content={text} />
          </div>
        )}

        {!editing && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              height: 20,
              opacity: hovered ? 1 : 0,
              transition: 'opacity 0.12s',
              pointerEvents: hovered ? 'auto' : 'none',
            }}
          >
            {sentAt && <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{sentAt}</span>}
            <button
              type="button"
              style={actionButtonStyle}
              onClick={copy}
              aria-label={uiText('components.copy.885410')}
              title={uiText('components.copy.885410')}
            >
              <Icon name="Copy" size="sm" style={{ width: 13, height: 13 }} />
            </button>
            {onEdit && (
              <button type="button" style={actionButtonStyle} onClick={startEdit} aria-label={uiText('chat.edit.2b5f23')} title={uiText('chat.edit.2b5f23')}>
                <Icon name="Pencil" size="sm" style={{ width: 13, height: 13 }} />
              </button>
            )}
          </div>
        )}
      </div>
      <div
        style={{
          width: 26,
          height: 26,
          borderRadius: 999,
          background: 'var(--lk-fg)',
          color: 'var(--lk-bg)',
          display: 'grid',
          placeItems: 'center',
          fontSize: 11,
          fontWeight: 600,
          flexShrink: 0,
        }}
        title={uiText('components.you.281007')}
        aria-hidden="true"
      >
        {initials}
      </div>
    </article>
  );
});

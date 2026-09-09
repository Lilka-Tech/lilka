import { memo } from 'react';
import { conversationReadabilityStyle, useConversationReadability } from '@/client/lilka/contexts/ConversationReadabilityContext';
import { t as uiText } from '@/client/lilka/i18n';
import { MessageContent, type RenderableMessageContent } from '../MessageContent';

export interface UserMsgProps {
  /** Message body. Plain text — no markdown rendering for user messages. */
  text: RenderableMessageContent;
  /** Two-letter author initials rendered in the right-side avatar circle. */
  authorInitials?: string;
}

/**
 * UserMsg — right-aligned chat bubble with author initials avatar.
 * Mirrors mock `UserMsg` (chat-mode.jsx:146-155).
 */
export const UserMsg = memo(function UserMsg({ text, authorInitials = 'YN' }: UserMsgProps) {
  const readability = conversationReadabilityStyle(useConversationReadability().preference);
  const initials = authorInitials.trim().slice(0, 2).toUpperCase() || 'YN';
  return (
    <article
      aria-label={uiText('components.user.message.a2dafa')}
      style={{ ...readability, display: 'flex', gap: 12, alignSelf: 'flex-end', maxWidth: 'min(85%, 72ch)', minWidth: 0 }}
    >
      <div
        style={{
          flex: 1,
          minWidth: 0,
          fontSize: 'var(--lk-chat-font-size, 13.5px)',
          lineHeight: 1.6,
          padding: 'var(--lk-chat-user-padding, 10px 14px)',
          background: 'var(--lk-bg-2)',
          borderRadius: 12,
          border: '1px solid var(--lk-border)',
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          wordBreak: 'break-word',
        }}
        dir="auto"
      >
        <MessageContent content={text} />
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

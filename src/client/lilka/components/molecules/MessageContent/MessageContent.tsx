import type { ConversationMessageContentPart } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { Icon } from '../../atoms/Icon';

export type RenderableMessageContent = string | ConversationMessageContentPart[];

export function messageContentToText(content: RenderableMessageContent | null | undefined): string {
  if (!content) return '';
  if (typeof content === 'string') return content;
  return content
    .map((part) => {
      if (part.type === 'text') return part.text;
      return `[arquivo: ${part.name}]`;
    })
    .filter(Boolean)
    .join('\n');
}

export function MessageContent({ content }: { content: RenderableMessageContent }) {
  const parts = typeof content === 'string' ? [{ type: 'text' as const, text: content }] : content;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {parts.map((part, index) => {
        const key = part.type === 'text' ? `text-${index}-${part.text.slice(0, 16)}` : `${part.type}-${part.attachmentId}`;
        if (part.type === 'text') {
          return (
            <span key={key} style={{ whiteSpace: 'pre-wrap' }}>
              {part.text}
            </span>
          );
        }
        if (part.type === 'image' && part.dataUrl) {
          return (
            <img
              key={key}
              src={part.dataUrl}
              alt={part.name}
              style={{
                width: 'min(280px, 100%)',
                maxHeight: 220,
                objectFit: 'contain',
                borderRadius: 6,
                border: '1px solid var(--lk-border)',
                background: 'var(--lk-bg)',
              }}
            />
          );
        }
        return (
          <span
            key={key}
            title={`${part.name} · ${part.mimeType} · ${(part.size / 1024).toFixed(1)} KB`}
            style={{
              display: 'inline-flex',
              width: 'fit-content',
              maxWidth: '100%',
              alignItems: 'center',
              gap: 6,
              padding: '4px 8px',
              background: 'var(--lk-bg-2)',
              border: '1px solid var(--lk-border)',
              borderRadius: 6,
              fontSize: 11,
              color: 'var(--lk-fg-2)',
              fontFamily: 'var(--lk-ff-mono)',
            }}
          >
            <Icon name="File" size="sm" />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{part.name}</span>
          </span>
        );
      })}
    </div>
  );
}

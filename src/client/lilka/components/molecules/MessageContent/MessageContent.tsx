import type { ConversationMessageContentPart } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { Icon } from '../../atoms/Icon';

export type RenderableMessageContent = string | ConversationMessageContentPart[];

type MediaPart = Exclude<ConversationMessageContentPart, { type: 'text' }>;

function mediaName(part: MediaPart): string {
  if (part.name) return part.name;
  const source = part.path ?? part.url ?? '';
  const cleaned = source.split(/[?#]/)[0] ?? '';
  const base = cleaned.split('/').filter(Boolean).pop();
  return base || 'arquivo';
}

function mediaType(part: MediaPart): string | undefined {
  return part.mimeType ?? part.mediaType;
}

function isImagePart(part: MediaPart): boolean {
  return part.type === 'image' || (mediaType(part)?.startsWith('image/') ?? false);
}

export function messageContentToText(content: RenderableMessageContent | null | undefined): string {
  if (!content) return '';
  if (typeof content === 'string') return content;
  return content
    .map((part) => (part.type === 'text' ? part.text : `[arquivo: ${mediaName(part)}]`))
    .filter(Boolean)
    .join('\n');
}

export function MessageContent({ content }: { content: RenderableMessageContent }) {
  const parts = typeof content === 'string' ? [{ type: 'text' as const, text: content }] : content;
  const visibleParts = parts.filter((part) => part.type !== 'text' || part.text.trim().length > 0);
  if (visibleParts.length === 0) {
    return (
      <span style={{ color: 'var(--lk-fg-3)' }} role="note">
        Mensagem sem conteúdo visível.
      </span>
    );
  }
  return (
    <div style={{ display: 'flex', minWidth: 0, maxWidth: '100%', flexDirection: 'column', gap: 8 }}>
      {visibleParts.map((part) => {
        if (part.type === 'text') {
          return (
            <span key={`text-${part.text.slice(0, 32)}`} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }} dir="auto">
              {part.text}
            </span>
          );
        }
        const key = `${part.type}-${part.url ?? part.attachmentId ?? part.path ?? mediaName(part)}`;
        if (isImagePart(part) && part.dataUrl) {
          return (
            <img
              key={key}
              src={part.dataUrl}
              alt={mediaName(part)}
              style={{
                width: 'min(280px, 100%)',
                maxHeight: 220,
                objectFit: 'contain',
                borderRadius: 6,
                border: '1px solid var(--lk-border)',
                background: 'var(--lk-bg)',
                display: 'block',
              }}
            />
          );
        }
        const type = mediaType(part);
        const sizeLabel = typeof part.size === 'number' ? ` · ${(part.size / 1024).toFixed(1)} KB` : '';
        return (
          <span
            key={key}
            title={`${mediaName(part)}${type ? ` · ${type}` : ''}${sizeLabel}`}
            style={{
              display: 'inline-flex',
              width: 'fit-content',
              maxWidth: '100%',
              minWidth: 0,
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
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{mediaName(part)}</span>
          </span>
        );
      })}
    </div>
  );
}

import type { ConversationMessageContentPart } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { Icon } from '../../atoms/Icon';

export type RenderableMessageContent = string | ConversationMessageContentPart[];

type MediaPart = Exclude<ConversationMessageContentPart, { type: 'text' } | { type: 'knowledge' }>;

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
    .map((part) => {
      if (part.type === 'text') return part.text;
      if (part.type === 'knowledge') return `[Conhecimento: ${part.source}]`;
      return `[arquivo: ${mediaName(part as MediaPart)}]`;
    })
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
        if (part.type === 'knowledge') {
          return (
            <span
              key={`knowledge-${part.source}`}
              title={`Contexto injetado da base de conhecimento: ${part.source}`}
              style={{
                display: 'inline-flex',
                width: 'fit-content',
                alignItems: 'center',
                gap: 6,
                padding: '4px 8px',
                background: 'var(--lk-accent-soft)',
                border: '1px solid var(--lk-accent)',
                borderRadius: 6,
                fontSize: 11,
                color: 'var(--lk-accent)',
                fontWeight: 600,
              }}
            >
              <Icon name="DB" size="sm" />
              <span>Conhecimento: {part.source}</span>
            </span>
          );
        }
        const media = part as MediaPart;
        const key = `${media.type}-${media.url ?? media.attachmentId ?? media.path ?? mediaName(media)}`;
        if (isImagePart(media) && media.dataUrl) {
          return (
            <img
              key={key}
              src={media.dataUrl}
              alt={mediaName(media)}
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
        const type = mediaType(media);
        const sizeLabel = typeof media.size === 'number' ? ` · ${(media.size / 1024).toFixed(1)} KB` : '';
        return (
          <span
            key={key}
            title={`${mediaName(media)}${type ? ` · ${type}` : ''}${sizeLabel}`}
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
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{mediaName(media)}</span>
          </span>
        );
      })}
    </div>
  );
}

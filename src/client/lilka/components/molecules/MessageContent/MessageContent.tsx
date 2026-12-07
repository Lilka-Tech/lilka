import { t as uiText } from '@/client/lilka/i18n';
import type { ConversationMessageContentPart } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { Icon } from '../../atoms/Icon';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

export type RenderableMessageContent = string | ConversationMessageContentPart[];

type MediaPart = Extract<ConversationMessageContentPart, { type: 'file' | 'image' }>;

function mediaName(part: MediaPart): string {
  if (part.name) return part.name;
  const source = part.path ?? part.url ?? '';
  const cleaned = source.split(/[?#]/)[0] ?? '';
  const base = cleaned.split('/').filter(Boolean).pop();
  return base || uiText('components.file.df562e');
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
      if (part.type === 'file' || part.type === 'image') return uiText('components.file.f61e15', { value0: mediaName(part) });
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

export function MessageContent({ content }: { content: RenderableMessageContent }) {
  const parts = typeof content === 'string' ? [{ type: 'text' as const, text: content }] : content;
  const visibleParts = parts.filter((part) => (part.type === 'text' ? part.text.trim().length > 0 : part.type === 'file' || part.type === 'image'));
  if (visibleParts.length === 0) {
    return (
      <Text as="span" tone="muted" role="note">
        {uiText('components.message.has.no.visible.content.fde112')}
      </Text>
    );
  }
  return (
    <Stack gap={8} style={{ minWidth: 0, maxWidth: '100%' }}>
      {visibleParts.map((part) => {
        if (part.type === 'text') {
          return (
            <span key={`text-${part.text.slice(0, 32)}`} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }} dir="auto">
              {part.text}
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
          <Text
            as="span"
            key={key}
            title={`${mediaName(media)}${type ? ` · ${type}` : ''}${sizeLabel}`}
            size={11}
            tone="secondary"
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
              fontFamily: 'var(--lk-ff-mono)',
            }}
          >
            <Icon name="File" size="sm" />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{mediaName(media)}</span>
          </Text>
        );
      })}
    </Stack>
  );
}

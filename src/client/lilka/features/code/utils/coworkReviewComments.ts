import { type ChatComposerAttachment, isReviewCommentAttachment } from '@/client/lilka/features/chat/components/ChatComposer';

export function reviewCommentsForScope(attachments: ChatComposerAttachment[], scopeId: string): boolean {
  return attachments.some((item) => isReviewCommentAttachment(item) && item.scopeId === scopeId);
}

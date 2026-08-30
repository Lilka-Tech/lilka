import { type ChatComposerAttachment, type FileComposerAttachment, isReviewCommentAttachment } from './components/ChatComposer/ChatComposer';

export interface UploadedFileAttachment {
  kind?: 'file';
  id: string;
  name: string;
  mimeType: string;
  size: number;
  path?: string;
}

export type UploadedAttachment = UploadedFileAttachment;

/**
 * Converts selected ChatComposerAttachments into stream metadata. The current
 * local server accepts attachment refs inline on the message stream; there is
 * no separate attachment upload router in this build.
 */
export async function uploadAttachments(attachments: ChatComposerAttachment[], _onError?: (message: string) => void): Promise<UploadedAttachment[]> {
  if (attachments.length === 0) return [];
  return attachments
    .filter((attachment): attachment is FileComposerAttachment => !isReviewCommentAttachment(attachment))
    .map((attachment) => {
      return {
        kind: attachment.kind,
        id: attachment.id,
        name: attachment.name,
        mimeType: attachment.file?.type || attachment.mimeType || 'application/octet-stream',
        size: attachment.size,
        path: attachment.path,
      };
    });
}

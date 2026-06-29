import type { ChatComposerAttachment } from './components/ChatComposer/ChatComposer';

export interface UploadedAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  path?: string;
}

/**
 * Converts selected ChatComposerAttachments into stream metadata. The current
 * local server accepts attachment refs inline on the message stream; there is
 * no separate attachment upload router in this build.
 */
export async function uploadAttachments(attachments: ChatComposerAttachment[], _onError?: (message: string) => void): Promise<UploadedAttachment[]> {
  if (attachments.length === 0) return [];
  return attachments.map((attachment) => ({
    id: attachment.id,
    name: attachment.name,
    mimeType: attachment.file?.type || attachment.mimeType || 'application/octet-stream',
    size: attachment.size,
    path: attachment.path,
  }));
}

import { trpcClient } from '@/client/lilka/service';
import type { ChatComposerAttachment } from './components/ChatComposer/ChatComposer';

export interface UploadedAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx === -1 ? result : result.slice(commaIdx + 1));
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Uploads ChatComposerAttachments via `attachmentRouter.uploadAttachment`
 * and returns the persisted metadata ready to be embedded on a message.
 * Failures are toasted per-file; the caller decides whether the partial
 * set is acceptable.
 */
export async function uploadAttachments(
  attachments: ChatComposerAttachment[],
  onError?: (message: string) => void,
): Promise<UploadedAttachment[]> {
  if (attachments.length === 0) return [];
  const results: UploadedAttachment[] = [];
  for (const attachment of attachments) {
    try {
      const dataBase64 = await fileToBase64(attachment.file);
      const uploaded = await trpcClient.attachmentRouter.uploadAttachment.mutate({
        name: attachment.name,
        mimeType: attachment.file.type || 'application/octet-stream',
        dataBase64,
      });
      results.push({
        id: uploaded.id,
        name: uploaded.name,
        mimeType: uploaded.mimeType,
        size: uploaded.size,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      onError?.(`Falha ao enviar ${attachment.name}: ${message}`);
    }
  }
  return results;
}

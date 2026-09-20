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

/** Persist browser files before passing local attachment references to generation. */
export async function uploadAttachments(attachments: ChatComposerAttachment[], _onError?: (message: string) => void): Promise<UploadedAttachment[]> {
  const files = attachments.filter((attachment): attachment is FileComposerAttachment => !isReviewCommentAttachment(attachment));
  if (files.length > 10) throw new Error('Envie no máximo 10 anexos por mensagem.');
  return Promise.all(
    files.map(async (attachment) => {
      let path = attachment.path;
      if (attachment.file && !path) {
        const response = await fetch(`/api/chat-attachments?name=${encodeURIComponent(attachment.name)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: attachment.file,
        });
        if (!response.ok) throw new Error(`Não foi possível enviar ${attachment.name} (${response.status}).`);
        const result = (await response.json()) as { path?: string };
        if (!result.path) throw new Error(`O servidor não confirmou o envio de ${attachment.name}.`);
        path = result.path;
      }
      if (!path) throw new Error(`Anexo sem conteúdo: ${attachment.name}. Anexe o arquivo novamente.`);
      return {
        kind: attachment.kind,
        id: attachment.id,
        name: attachment.name,
        mimeType: attachment.file?.type || attachment.mimeType || 'application/octet-stream',
        size: attachment.size,
        path,
      };
    }),
  );
}

import { useCallback, useState } from 'react';

export interface Attachment {
  id: string;
  name: string;
  path: string;
  extension: string;
}

export const LILKA_FILE_CONTEXT_MIME = 'application/x-lilka-file-context';

function attachmentNameFromPath(path: string): string {
  const normalized = path.trim().replace(/\/+$/, '');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function attachmentExtension(path: string): string {
  const name = attachmentNameFromPath(path);
  const idx = name.lastIndexOf('.');
  if (idx < 0 || idx === name.length - 1) return '';
  return name.slice(idx + 1).toLowerCase();
}

function createAttachment(name: string, path: string): Attachment | null {
  const cleanPath = path.trim();
  if (!cleanPath) return null;
  const cleanName = name.trim() || attachmentNameFromPath(cleanPath);
  return {
    id: `${cleanPath}-${crypto.randomUUID()}`,
    name: cleanName,
    path: cleanPath,
    extension: attachmentExtension(cleanPath),
  };
}

function formatPromptAttachmentPath(path: string): string {
  if (!/[\s"\\]/.test(path)) return `@${path}`;
  return `@"${path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function parseDroppedText(value: string): Attachment[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((path) => createAttachment(attachmentNameFromPath(path), path))
    .filter((attachment): attachment is Attachment => Boolean(attachment));
}

export function getFileContextsFromDataTransfer(dataTransfer: DataTransfer): Attachment[] {
  const result: Attachment[] = [];
  const encoded = dataTransfer.getData(LILKA_FILE_CONTEXT_MIME);
  if (encoded) {
    try {
      const parsed = JSON.parse(encoded) as { path?: unknown; name?: unknown };
      if (typeof parsed.path === 'string') {
        const attachment = createAttachment(typeof parsed.name === 'string' ? parsed.name : attachmentNameFromPath(parsed.path), parsed.path);
        if (attachment) result.push(attachment);
      }
    } catch {
      /* ignore malformed drag payloads */
    }
  }

  for (const file of Array.from(dataTransfer.files)) {
    const fileWithPath = file as File & { path?: string };
    const attachment = createAttachment(file.name, fileWithPath.path ?? file.name);
    if (attachment) result.push(attachment);
  }

  if (result.length > 0) return result;
  return parseDroppedText(dataTransfer.getData('text/uri-list') || dataTransfer.getData('text/plain'));
}

export function useAttachments() {
  const [attachments, setAttachments] = useState<Attachment[]>([]);

  const addAttachment = useCallback((name: string, path: string) => {
    const attachment = createAttachment(name, path);
    if (!attachment) return;
    setAttachments((prev) => (prev.some((item) => item.path === attachment.path) ? prev : [...prev, attachment]));
  }, []);

  const addAttachments = useCallback((next: Attachment[]) => {
    setAttachments((prev) => {
      const paths = new Set(prev.map((attachment) => attachment.path));
      const unique = next.filter((attachment) => {
        if (paths.has(attachment.path)) return false;
        paths.add(attachment.path);
        return true;
      });
      return [...prev, ...unique];
    });
  }, []);

  const removeAttachment = useCallback((id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const clearAttachments = useCallback(() => {
    setAttachments([]);
  }, []);

  const serializeAttachments = useCallback(
    (text: string): string => {
      if (attachments.length === 0) return text;
      const lines = ['Arquivos no contexto:', ...attachments.map((a) => formatPromptAttachmentPath(a.path))].join('\n');
      return text ? `${text}\n\n${lines}` : lines;
    },
    [attachments],
  );

  return { attachments, addAttachment, addAttachments, removeAttachment, clearAttachments, serializeAttachments };
}

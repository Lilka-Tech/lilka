import { useCallback, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';

export interface Attachment {
  id: string;
  name: string;
  path: string;
  extension: string;
}

export interface AttachmentDropResult {
  attachments: Attachment[];
  rejectedPaths: string[];
}

export const LILKA_FILE_CONTEXT_MIME = 'application/x-lilka-file-context';
const UNSUPPORTED_URI_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

function attachmentId(path: string): string {
  return `attachment:${encodeURIComponent(path)}`;
}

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
  if (!isValidAttachmentPath(cleanPath)) return null;
  const cleanName = name.trim() || attachmentNameFromPath(cleanPath);
  return {
    id: attachmentId(cleanPath),
    name: cleanName,
    path: cleanPath,
    extension: attachmentExtension(cleanPath),
  };
}

function normalizeAttachmentPath(value: string): string | null {
  const cleanValue = value.trim();
  if (!cleanValue) return null;
  if (!cleanValue.startsWith('file://')) return cleanValue;
  try {
    const url = new URL(cleanValue);
    if (url.hostname && url.hostname !== 'localhost') return null;
    return decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
}

function isValidAttachmentPath(path: string): boolean {
  if (!path || /[\0\r\n]/.test(path)) return false;
  if (UNSUPPORTED_URI_SCHEME.test(path) && !path.startsWith('file://')) return false;
  return attachmentNameFromPath(path).length > 0;
}

function formatPromptAttachmentPath(path: string): string {
  if (!/[\s"\\]/.test(path)) return `@${path}`;
  return `@"${path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function parseDroppedText(value: string): AttachmentDropResult {
  if (!value.trim()) return { attachments: [], rejectedPaths: [] };
  const lines = value.split(/\r?\n/).map((line) => line.trim());
  return lines
    .filter((line, index) => !line.startsWith('#') && !(line === '' && index === lines.length - 1))
    .reduce<AttachmentDropResult>(
      (result, line) => {
        const path = normalizeAttachmentPath(line);
        const attachment = path ? createAttachment(attachmentNameFromPath(path), path) : null;
        if (attachment) result.attachments.push(attachment);
        else result.rejectedPaths.push(line);
        return result;
      },
      { attachments: [], rejectedPaths: [] },
    );
}

export function getFileContextDropResult(dataTransfer: DataTransfer): AttachmentDropResult {
  const result: Attachment[] = [];
  const rejectedPaths: string[] = [];
  const encoded = dataTransfer.getData(LILKA_FILE_CONTEXT_MIME);
  if (encoded) {
    try {
      const parsed = JSON.parse(encoded) as { path?: unknown; name?: unknown };
      if (typeof parsed.path === 'string') {
        const path = normalizeAttachmentPath(parsed.path);
        const attachment = path ? createAttachment(typeof parsed.name === 'string' ? parsed.name : attachmentNameFromPath(path), path) : null;
        if (attachment) result.push(attachment);
        else rejectedPaths.push(parsed.path);
      }
    } catch {
      /* ignore malformed drag payloads */
    }
  }

  for (const file of Array.from(dataTransfer.files)) {
    const fileWithPath = file as File & { path?: string };
    const attachment = createAttachment(file.name, fileWithPath.path ?? file.name);
    if (attachment) result.push(attachment);
    else rejectedPaths.push(fileWithPath.path ?? file.name);
  }

  if (result.length > 0 || rejectedPaths.length > 0) return deduplicateDropResult({ attachments: result, rejectedPaths });
  return deduplicateDropResult(parseDroppedText(dataTransfer.getData('text/uri-list') || dataTransfer.getData('text/plain')));
}

export function getFileContextsFromDataTransfer(dataTransfer: DataTransfer): Attachment[] {
  return getFileContextDropResult(dataTransfer).attachments;
}

function deduplicateDropResult(dropResult: AttachmentDropResult): AttachmentDropResult {
  const paths = new Set<string>();
  const attachments = dropResult.attachments.filter((attachment) => {
    if (paths.has(attachment.path)) return false;
    paths.add(attachment.path);
    return true;
  });
  return { attachments, rejectedPaths: [...dropResult.rejectedPaths] };
}

function describeAttachmentRejection(rejectedPaths: string[], duplicateCount = 0): string | null {
  if (rejectedPaths.length === 0 && duplicateCount === 0) return null;
  const rejectedPathLabel = rejectedPaths[0]?.trim() ? rejectedPaths[0] : uiText('components.empty.8af2cc');
  const invalidMessage =
    rejectedPaths.length === 0
      ? null
      : rejectedPaths.length === 1
        ? uiText('hooks.attachment.ignored.invalid.path.09cf6c', { value0: rejectedPathLabel })
        : uiText('hooks.attachments.ignored.due.to.invalid.paths.271ad5', { value0: rejectedPaths.length });
  const duplicateMessage =
    duplicateCount === 0
      ? null
      : duplicateCount === 1
        ? '1 anexo duplicado foi ignorado.'
        : uiText('hooks.duplicate.attachments.ignored.6d53b6', { value0: duplicateCount });
  return [invalidMessage, duplicateMessage].filter(Boolean).join(' ');
}

export function useAttachments() {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachmentFeedback, setAttachmentFeedback] = useState<string | null>(null);

  const addAttachment = useCallback((name: string, path: string) => {
    const attachment = createAttachment(name, path);
    if (!attachment) {
      setAttachmentFeedback(describeAttachmentRejection([path]));
      return;
    }
    setAttachments((prev) => {
      if (prev.some((item) => item.path === attachment.path)) {
        setAttachmentFeedback(describeAttachmentRejection([], 1));
        return prev;
      }
      setAttachmentFeedback(null);
      return [...prev, attachment];
    });
  }, []);

  const addAttachments = useCallback((next: Attachment[] | AttachmentDropResult) => {
    const dropResult = Array.isArray(next) ? { attachments: next, rejectedPaths: [] } : next;
    setAttachments((prev) => {
      const paths = new Set(prev.map((attachment) => attachment.path));
      let duplicateCount = 0;
      const unique = dropResult.attachments.filter((attachment) => {
        if (paths.has(attachment.path)) return false;
        paths.add(attachment.path);
        return true;
      });
      duplicateCount = dropResult.attachments.length - unique.length;
      setAttachmentFeedback(describeAttachmentRejection(dropResult.rejectedPaths, duplicateCount));
      return [...prev, ...unique];
    });
  }, []);

  const removeAttachment = useCallback((id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const clearAttachments = useCallback(() => {
    setAttachments([]);
    setAttachmentFeedback(null);
  }, []);

  const serializeAttachments = useCallback(
    (text: string): string => {
      if (attachments.length === 0) return text;
      const lines = ['Arquivos no contexto:', ...attachments.map((a) => formatPromptAttachmentPath(a.path))].join('\n');
      return text ? `${text}\n\n${lines}` : lines;
    },
    [attachments],
  );

  return { attachments, attachmentFeedback, addAttachment, addAttachments, removeAttachment, clearAttachments, serializeAttachments };
}

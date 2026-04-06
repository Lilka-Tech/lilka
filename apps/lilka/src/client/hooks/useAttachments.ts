import { useCallback, useState } from 'react';

export interface Attachment {
  id: string;
  name: string;
  path: string;
  extension: string;
}

export function useAttachments() {
  const [attachments, setAttachments] = useState<Attachment[]>([]);

  const addAttachment = useCallback((name: string, path: string) => {
    const extension = path.split('.').pop()?.toLowerCase() ?? '';
    setAttachments((prev) => [
      ...prev,
      { id: crypto.randomUUID(), name, path, extension },
    ]);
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
      const lines = attachments
        .map((a) => `[arquivo: ${a.name}] (${a.path})`)
        .join('\n');
      return text ? `${text}\n\n${lines}` : lines;
    },
    [attachments],
  );

  return { attachments, addAttachment, removeAttachment, clearAttachments, serializeAttachments };
}

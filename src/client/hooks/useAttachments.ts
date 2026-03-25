import { useCallback, useState } from 'react';

export interface Attachment {
  id: string;
  type: 'file' | 'text';
  name: string;
  content?: string;
  file?: File;
  size?: number;
}

export function useAttachments() {
  const [attachments, setAttachments] = useState<Attachment[]>([]);

  const addFileAttachment = useCallback((file: File) => {
    const attachment: Attachment = {
      id: crypto.randomUUID(),
      type: 'file',
      name: file.name,
      file,
      size: file.size,
    };
    setAttachments((prev) => [...prev, attachment]);
  }, []);

  const addTextAttachment = useCallback((text: string) => {
    const attachment: Attachment = {
      id: crypto.randomUUID(),
      type: 'text',
      name: `Texto colado (${text.length} chars)`,
      content: text,
    };
    setAttachments((prev) => [...prev, attachment]);
  }, []);

  const removeAttachment = useCallback((id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const clearAttachments = useCallback(() => {
    setAttachments([]);
  }, []);

  return { attachments, addFileAttachment, addTextAttachment, removeAttachment, clearAttachments };
}

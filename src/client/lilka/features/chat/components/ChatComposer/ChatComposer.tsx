import { type ChangeEvent, type KeyboardEvent, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FileAttachmentChip } from '@/client/lilka/components/molecules/FileAttachmentChip';

export interface ChatComposerAttachment {
  id: string;
  name: string;
  extension: string;
  size: number;
  file: File;
}

export interface ChatComposerProps {
  onSend: (text: string, attachments: ChatComposerAttachment[]) => void | Promise<void>;
  disabled?: boolean;
  placeholder?: string;
}

function extractExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx < 0 || idx === name.length - 1) return '';
  return name.slice(idx + 1).toLowerCase();
}

export function ChatComposer({ onSend, disabled = false, placeholder = 'Pergunte algo… · Enter para enviar' }: ChatComposerProps) {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<ChatComposerAttachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async () => {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || disabled || isSubmitting) return;
    setIsSubmitting(true);
    setText('');
    setAttachments([]);
    try {
      await onSend(trimmed, attachments);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const handleFilesSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const next: ChatComposerAttachment[] = [];
    for (const file of Array.from(files)) {
      next.push({
        id: `${file.name}-${file.lastModified}-${file.size}`,
        name: file.name,
        extension: extractExtension(file.name),
        size: file.size,
        file,
      });
    }
    setAttachments((prev) => [...prev, ...next]);
    e.target.value = '';
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  const canSend = !disabled && !isSubmitting && (text.trim().length > 0 || attachments.length > 0);

  return (
    <div style={{ padding: '12px 20px 20px', display: 'flex', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: 720, position: 'relative' }}>
        <div
          style={{
            background: 'var(--lk-panel)',
            border: '1px solid var(--lk-border-strong)',
            borderRadius: 12,
            boxShadow: 'var(--lk-sh-3)',
            padding: 10,
            opacity: disabled ? 0.6 : 1,
          }}
        >
          {attachments.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              {attachments.map((a) => (
                <FileAttachmentChip key={a.id} name={a.name} extension={a.extension} onRemove={() => removeAttachment(a.id)} />
              ))}
            </div>
          )}
          <textarea
            ref={textareaRef}
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            disabled={disabled}
            style={{
              width: '100%',
              padding: '4px 6px',
              border: 0,
              background: 'transparent',
              outline: 'none',
              resize: 'none',
              fontSize: 13.5,
              lineHeight: 1.5,
              color: 'var(--lk-fg)',
              fontFamily: 'inherit',
            }}
            aria-label="Mensagem"
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, position: 'relative' }}>
            <Button variant="ghost" size="sm" disabled={disabled} onClick={() => fileInputRef.current?.click()} aria-label="Anexar arquivo">
              <Icon name="Folder" size="sm" /> Anexar
            </Button>
            <input ref={fileInputRef} type="file" multiple hidden onChange={handleFilesSelected} aria-hidden="true" tabIndex={-1} />
            <div style={{ flex: 1 }} />
            <Button variant="primary" size="sm" onClick={() => void handleSubmit()} disabled={!canSend}>
              <Icon name="Send" size="sm" /> Enviar
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

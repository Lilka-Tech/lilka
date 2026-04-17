import type { Attachment } from '@client/lilka/hooks/useAttachments';
import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import { cn } from '@/client/lilka/lib/utils';
import { FileAttachmentChip } from '../../molecules/FileAttachmentChip';

export interface ChatInputProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  attachments: Attachment[];
  onRemoveAttachment: (id: string) => void;
  disabled?: boolean;
  placeholder?: string;
  inputModalities?: string[] | null;
}

export const ChatInput: React.FC<ChatInputProps> = ({
  value,
  onChange,
  onSend,
  attachments,
  onRemoveAttachment,
  disabled = false,
  placeholder = 'Digite uma mensagem...',
  inputModalities,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!value && textareaRef.current) {
      textareaRef.current.style.height = '';
    }
  }, [value]);

  const hasAttachments = attachments.length > 0;
  const canSend = (value.trim() || hasAttachments) && !disabled;
  const supportsNonTextInput = !inputModalities || inputModalities.some((m) => m === 'image' || m === 'audio' || m === 'video');

  const handleTextareaChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      onChange(e.target.value);
      const textarea = e.target;
      textarea.style.height = '0';
      textarea.style.height = `${Math.max(textarea.scrollHeight, 24)}px`;
    },
    [onChange],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (canSend) onSend();
      }
    },
    [canSend, onSend],
  );

  return (
    <div className="flex flex-col border-t border-border bg-bg">
      {hasAttachments && (
        <div className="flex max-h-[80px] flex-wrap gap-2 overflow-y-auto border-b border-border px-4 py-2">
          {attachments.map((attachment) => (
            <FileAttachmentChip
              key={attachment.id}
              name={attachment.name}
              extension={attachment.extension}
              onRemove={() => onRemoveAttachment(attachment.id)}
            />
          ))}
        </div>
      )}
      <div className={cn('flex w-full items-end gap-3 bg-bg px-4 py-3 transition duration-fast ease-out', 'focus-within:bg-surface/40')}>
        <textarea
          ref={textareaRef}
          className={cn(
            'max-h-[30vh] min-h-[24px] flex-1 resize-none overflow-y-auto border-none bg-transparent font-sans text-sm leading-[1.6] text-fg outline-none',
            'placeholder:text-fg-subtle disabled:opacity-50',
          )}
          value={value}
          onChange={handleTextareaChange}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          rows={1}
        />
        {!supportsNonTextInput && attachments.length === 0 && (
          <span
            className="self-center whitespace-nowrap rounded-sm border border-border px-2 py-[2px] font-mono text-[10px] tracking-[0.04em] text-fg-subtle"
            title="Este agente só aceita texto como input"
          >
            texto
          </span>
        )}
        <div className="flex flex-shrink-0 items-center">
          <button
            type="button"
            className={cn(
              'flex h-8 w-8 items-center justify-center rounded-md border border-border bg-transparent text-accent transition duration-fast ease-out',
              'hover:enabled:border-accent hover:enabled:accent-glow hover:enabled:bg-surface',
              'disabled:cursor-not-allowed disabled:opacity-30 disabled:text-fg-subtle',
              'cursor-pointer',
            )}
            onClick={onSend}
            disabled={!canSend}
            title="Enviar"
            aria-label="Enviar"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 19V5" />
              <path d="m5 12 7-7 7 7" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
};

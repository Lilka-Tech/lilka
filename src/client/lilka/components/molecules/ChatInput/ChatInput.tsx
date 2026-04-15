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
  const supportsNonTextInput =
    !inputModalities ||
    inputModalities.some((m) => m === 'image' || m === 'audio' || m === 'video');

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
    <div className="flex flex-col">
      {hasAttachments && (
        <div className="flex max-h-[80px] flex-wrap gap-[var(--spacing-2)] overflow-y-auto rounded-t-[var(--radius-lg)] border border-b-0 border-[var(--outline-variant)] bg-[var(--surface-container)] px-[var(--spacing-3)] py-[var(--spacing-2)]">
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
      <div
        className={cn(
          'flex items-end gap-[var(--spacing-2)] border border-[var(--outline-variant)] bg-[var(--surface-container)] p-[var(--spacing-3)] transition-[border-color,box-shadow] duration-[80ms] ease-out focus-within:border-[var(--outline)] focus-within:shadow-[0_0_0_1px_var(--tint-white-soft)]',
          hasAttachments
            ? 'rounded-b-[var(--radius-lg)] rounded-t-none'
            : 'rounded-[var(--radius-lg)]',
        )}
      >
        <textarea
          ref={textareaRef}
          className="max-h-[30vh] min-h-[24px] flex-1 resize-none overflow-y-auto border-none bg-transparent text-sm leading-[1.5] text-[var(--on-surface)] outline-none font-sans placeholder:text-[var(--on-surface-variant)] placeholder:opacity-60 disabled:opacity-50"
          value={value}
          onChange={handleTextareaChange}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          rows={1}
        />
        {!supportsNonTextInput && attachments.length === 0 && (
          <span
            className="self-center whitespace-nowrap rounded-[var(--radius-sm)] bg-[var(--surface-container-high)] px-[var(--spacing-2)] py-[2px] text-[10px] tracking-[0.02em] text-[var(--on-surface-variant)] opacity-50"
            title="Este agente só aceita texto como input"
          >
            Somente texto
          </span>
        )}
        <div className="flex flex-shrink-0 items-center gap-[var(--spacing-1-5)]">
          <button
            type="button"
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-[var(--radius-full)] border-none bg-accent text-sm font-semibold text-[var(--on-accent)] transition-[background,transform,opacity] duration-[80ms] ease-out',
              'hover:enabled:bg-[var(--accent-hover)] hover:enabled:-translate-y-px',
              'active:enabled:translate-y-0',
              'disabled:cursor-not-allowed disabled:opacity-30',
              'focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--surface-basis),0_0_0_3px_hsl(var(--accent))]',
              'cursor-pointer',
            )}
            onClick={onSend}
            disabled={!canSend}
            title="Enviar"
          >
            {'\u2191'}
          </button>
        </div>
      </div>
    </div>
  );
};

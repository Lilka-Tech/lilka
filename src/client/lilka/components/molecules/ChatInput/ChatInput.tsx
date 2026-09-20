import type { Attachment } from '@client/lilka/hooks/useAttachments';
import type React from 'react';
import { useCallback, useEffect, useId, useRef } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { t as uiText } from '@/client/lilka/i18n';
import { cn } from '@/client/lilka/lib/utils';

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

function cleanAttachmentName(name: string): string {
  return name.trim() || uiText('components.unnamed.file.959d4a');
}

function cleanAttachmentExtension(extension?: string): string | null {
  const cleanExtension = extension?.trim().replace(/^\./u, '').toLowerCase();
  return cleanExtension || null;
}

export const ChatInput: React.FC<ChatInputProps> = ({
  value,
  onChange,
  onSend,
  attachments,
  onRemoveAttachment,
  disabled = false,
  placeholder = uiText('components.type.a.message.2cc199'),
  inputModalities,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputId = useId();
  const textOnlyNoticeId = `${inputId}-text-only`;
  const reduced = useReducedMotion();
  const animate = !reduced;

  const resizeTextarea = useCallback((textarea: HTMLTextAreaElement) => {
    textarea.style.height = '0';
    textarea.style.height = `${Math.max(textarea.scrollHeight, 44)}px`;
  }, []);

  useEffect(() => {
    if (!textareaRef.current) return;
    if (!value) {
      textareaRef.current.style.height = '';
      return;
    }
    resizeTextarea(textareaRef.current);
  }, [resizeTextarea, value]);

  const hasAttachments = attachments.length > 0;
  const hasMessage = value.trim().length > 0;
  const canSend = (hasMessage || hasAttachments) && !disabled;
  const supportsNonTextInput = !inputModalities || inputModalities.some((m) => m === 'image' || m === 'audio' || m === 'video');
  const sendDisabledCopy = disabled ? uiText('components.input.disabled.fd65ea') : uiText('components.type.a.message.or.attach.a.file.to.send.766871');

  const handleTextareaChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      onChange(e.target.value);
      resizeTextarea(e.target);
    },
    [onChange, resizeTextarea],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.nativeEvent.isComposing) return;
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
        <ul
          className="m-0 flex max-h-28 list-none flex-wrap gap-2 overflow-y-auto border-b border-border px-3 py-2 sm:px-4"
          aria-label={uiText('components.message.attachments.5385c4')}
        >
          {attachments.map((attachment) => {
            const displayName = cleanAttachmentName(attachment.name);
            const displayExtension = cleanAttachmentExtension(attachment.extension);
            const attachmentLabel = displayExtension ? `${displayName}, ${displayExtension}` : displayName;
            return (
              <li
                key={attachment.id}
                className="inline-flex min-h-11 max-w-full min-w-0 items-center gap-1.5 rounded-[var(--radius-sm)] border border-border bg-surface py-1 pr-1 pl-2 text-xs text-fg sm:max-w-[320px]"
                title={attachmentLabel}
              >
                <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" dir="auto">
                  {displayName}
                </span>
                {displayExtension ? (
                  <span
                    className="max-w-16 flex-shrink-0 overflow-hidden text-ellipsis whitespace-nowrap rounded-[var(--radius-xs)] bg-bg px-1.5 py-0.5 font-mono text-[10px] text-fg-subtle"
                    aria-hidden="true"
                  >
                    {displayExtension}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="inline-flex min-h-11 min-w-11 flex-shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-xs)] border-0 bg-transparent p-0 text-fg-subtle transition duration-fast ease-out hover:bg-bg hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
                  onClick={() => onRemoveAttachment(attachment.id)}
                  disabled={disabled}
                  aria-label={uiText('components.remove.attachment.e97f15', { value0: displayName })}
                  title={uiText('components.remove.attachment.e97f15', { value0: displayName })}
                >
                  <Icon name="X" size="sm" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div
        className={cn('flex w-full min-w-0 items-end gap-2 bg-bg px-3 py-3 transition duration-fast ease-out sm:gap-3 sm:px-4', 'focus-within:bg-surface/40')}
      >
        <textarea
          ref={textareaRef}
          className={cn(
            'max-h-[30vh] min-h-11 flex-1 resize-none overflow-y-auto border-none bg-transparent py-2 font-sans text-sm leading-[1.6] text-fg outline-none',
            'placeholder:text-fg-subtle disabled:opacity-50',
          )}
          value={value}
          onChange={handleTextareaChange}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          rows={1}
          aria-label={uiText('components.message.eaffb6')}
          aria-describedby={!supportsNonTextInput && attachments.length === 0 ? textOnlyNoticeId : undefined}
          aria-keyshortcuts="Enter Shift+Enter"
        />
        {!supportsNonTextInput && attachments.length === 0 && (
          <span
            id={textOnlyNoticeId}
            className="min-h-11 max-w-24 self-center overflow-hidden text-ellipsis whitespace-nowrap rounded-sm border border-border px-2 py-3 text-[11px] text-fg-subtle sm:max-w-none"
            title={uiText('components.this.agent.accepts.text.messages.only.6e8816')}
          >
            {uiText('components.text.only.fe818e')}
          </span>
        )}
        <div className="flex flex-shrink-0 items-center">
          <button
            type="button"
            data-motion={animate ? 'press' : 'static'}
            className={cn(
              'flex h-11 w-11 items-center justify-center rounded-md border border-border bg-transparent text-accent transition duration-fast ease-out',
              'hover:enabled:border-accent hover:enabled:accent-glow hover:enabled:bg-surface',
              'disabled:cursor-not-allowed disabled:opacity-30 disabled:text-fg-subtle',
              'cursor-pointer',
              animate && 'lk-btn-press',
            )}
            onClick={onSend}
            disabled={!canSend}
            title={canSend ? uiText('components.send.message.enter.87e9ca') : sendDisabledCopy}
            aria-label={canSend ? uiText('components.send.message.87ae45') : sendDisabledCopy}
            aria-keyshortcuts="Enter"
          >
            <Icon name="Send" size="sm" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};

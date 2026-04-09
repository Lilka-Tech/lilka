import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import type { Attachment } from '../../../hooks/useAttachments';
import { FileAttachmentChip } from '../../atoms/FileAttachmentChip/FileAttachmentChip';
import './ChatInput.css';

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
  const supportsNonTextInput = !inputModalities || inputModalities.some(
    (m) => m === 'image' || m === 'audio' || m === 'video',
  );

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
    <div className="lilka-chat-input-wrapper">
      {hasAttachments && (
        <div className="chat-attachment-bar">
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
      <div className={`chat-input-area ${hasAttachments ? 'has-attachments' : 'no-attachments'}`}>
        <textarea
          ref={textareaRef}
          className="chat-input-textarea"
          value={value}
          onChange={handleTextareaChange}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          rows={1}
        />
        {!supportsNonTextInput && attachments.length === 0 && (
          <span className="chat-input-text-only" title="Este agente só aceita texto como input">
            Somente texto
          </span>
        )}
        <div className="chat-input-actions">
          <button
            type="button"
            className="chat-input-send-btn"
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

import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import type { Attachment } from '../../../hooks/useAttachments';
import './ChatInput.css';

export interface ChatInputProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  attachments: Attachment[];
  onAddFileAttachment: (file: File) => void;
  onAddTextAttachment: (text: string) => void;
  onRemoveAttachment: (id: string) => void;
  disabled?: boolean;
  placeholder?: string;
}

export const ChatInput: React.FC<ChatInputProps> = ({
  value,
  onChange,
  onSend,
  attachments,
  onAddFileAttachment,
  onAddTextAttachment,
  onRemoveAttachment,
  disabled = false,
  placeholder = 'Digite uma mensagem...',
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Reset textarea height when value is cleared externally (e.g. after send)
  useEffect(() => {
    if (!value && textareaRef.current) {
      textareaRef.current.style.height = '';
    }
  }, [value]);

  const hasAttachments = attachments.length > 0;
  const canSend = (value.trim() || hasAttachments) && !disabled;

  const handleTextareaChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      onChange(e.target.value);
      // Auto-grow (reset to 0 first so scrollHeight reflects actual content)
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

  const handleFileClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (!files) return;
      for (const file of Array.from(files)) {
        onAddFileAttachment(file);
      }
      e.target.value = '';
    },
    [onAddFileAttachment],
  );

  const handleConvertToAttachment = useCallback(() => {
    if (!value.trim()) return;
    onAddTextAttachment(value);
    onChange('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  }, [value, onAddTextAttachment, onChange]);

  return (
    <div className="lilka-chat-input-wrapper">
      {hasAttachments && (
        <div className="chat-attachment-bar">
          {attachments.map((attachment) => (
            <div key={attachment.id} className="attachment-chip">
              <span className="attachment-chip-icon">
                {attachment.type === 'file' ? '\u{1F4C4}' : '\u{1F4CB}'}
              </span>
              <span>{attachment.name}</span>
              <button
                type="button"
                className="attachment-chip-remove"
                onClick={() => onRemoveAttachment(attachment.id)}
              >
                {'\u2715'}
              </button>
            </div>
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
        <div className="chat-input-actions">
          <input
            ref={fileInputRef}
            type="file"
            className="chat-input-file-hidden"
            onChange={handleFileChange}
            multiple
          />
          <button
            type="button"
            className="chat-input-action-btn"
            onClick={handleFileClick}
            disabled={disabled}
            title="Anexar arquivo"
          >
            {'\u{1F4CE}'}
          </button>
          <button
            type="button"
            className="chat-input-action-btn"
            onClick={handleConvertToAttachment}
            disabled={disabled || !value.trim()}
            title="Converter texto em anexo"
          >
            Aa
          </button>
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

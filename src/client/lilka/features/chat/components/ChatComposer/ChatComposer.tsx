import { type ChangeEvent, type CSSProperties, type KeyboardEvent, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { FileAttachmentChip } from '@/client/lilka/components/molecules/FileAttachmentChip';
import { PromptAssistPanel, type PromptFileCandidate, usePromptAssist } from '@/client/lilka/components/molecules/PromptAssist';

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
  fileCandidates?: PromptFileCandidate[];
  assistantMode?: 'default' | 'turbo';
  onAssistantModeChange?: (mode: 'default' | 'turbo') => void;
  turboAvailable?: boolean;
}

function extractExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx < 0 || idx === name.length - 1) return '';
  return name.slice(idx + 1).toLowerCase();
}

export function ChatComposer({
  onSend,
  disabled = false,
  placeholder = 'Pergunte algo… · Enter para enviar',
  fileCandidates = [],
  assistantMode,
  onAssistantModeChange,
  turboAvailable = false,
}: ChatComposerProps) {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<ChatComposerAttachment[]>([]);
  const [assistIndex, setAssistIndex] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const assist = usePromptAssist({ value: text, fileCandidates });
  const assistOpen = assist.isOpen && assistIndex < assist.options.length;

  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async () => {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || disabled || isSubmitting) return;
    setIsSubmitting(true);
    setText('');
    setAttachments([]);
    try {
      await onSend(trimmed, attachments);
    } catch (error) {
      console.error('Failed to send message:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (assistOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAssistIndex((value) => (value + 1) % assist.options.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAssistIndex((value) => (value - 1 + assist.options.length) % assist.options.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const selected = assist.options[Math.min(assistIndex, assist.options.length - 1)];
        if (selected) selectAssistOption(selected);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setAssistIndex(assist.options.length);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const selectAssistOption = (option: (typeof assist.options)[number]) => {
    setText(assist.apply(option));
    window.requestAnimationFrame(() => textareaRef.current?.focus());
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
  const showAssistantToggle = Boolean(assistantMode && onAssistantModeChange);
  const turboEnabled = assistantMode === 'turbo';
  const turboTooltip = turboEnabled
    ? 'Turbo ativo: usa o agente mais rápido para esta resposta.'
    : 'Turbo desativado: usa o Assistente Geral. Ative para respostas mais rápidas.';

  return (
    <div style={{ width: '100%', padding: '12px 20px 20px', display: 'flex', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: 720, position: 'relative' }}>
        {assistOpen && <PromptAssistPanel options={assist.options} activeIndex={assistIndex} onSelect={selectAssistOption} />}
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
            onChange={(e) => {
              setText(e.target.value);
              setAssistIndex(0);
            }}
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
            {showAssistantToggle && (
              <Tooltip label={turboTooltip}>
                <Button
                  variant="ghost"
                  size="sm"
                  iconOnly
                  onClick={() => onAssistantModeChange?.(turboEnabled ? 'default' : 'turbo')}
                  disabled={!turboAvailable && !turboEnabled}
                  aria-label={turboEnabled ? 'Desativar Turbo' : 'Ativar Turbo'}
                  aria-pressed={turboEnabled}
                  style={
                    {
                      color: turboEnabled ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
                      background: turboEnabled ? 'var(--lk-accent-soft)' : undefined,
                      '--lk-tip-delay': '520ms',
                    } as CSSProperties
                  }
                >
                  <Icon name="Zap" size="sm" fill={turboEnabled ? 'currentColor' : 'none'} />
                </Button>
              </Tooltip>
            )}
            <Button variant="primary" size="sm" onClick={() => void handleSubmit()} disabled={!canSend}>
              <Icon name="Send" size="sm" /> Enviar
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

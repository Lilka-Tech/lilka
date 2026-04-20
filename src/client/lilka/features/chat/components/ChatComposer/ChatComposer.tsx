import { type KeyboardEvent, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';

export interface ChatComposerProps {
  /** Called with the trimmed text when the user sends. */
  onSend: (text: string) => void | Promise<void>;
  /** Disables the composer (e.g. while streaming or when no conversation is active). */
  disabled?: boolean;
  /** Estimated-cost hint shown next to the Send button (mock: `~$0.08 estimado`). */
  costHint?: string;
  /** Optional override for the textarea placeholder. */
  placeholder?: string;
}

/**
 * ChatComposer — bottom composer card with textarea, attachment stub, cost
 * hint and primary Send button. Submits on click or ⌘/Ctrl + Enter (bare
 * Enter inserts a newline, matching the mock's `⌘↵ para enviar` affordance).
 * Mirrors mock `chat-mode.jsx:99-118`.
 */
export function ChatComposer({ onSend, disabled = false, costHint = '~$0.08 estimado', placeholder = 'Pergunte algo… · ⌘↵ para enviar' }: ChatComposerProps) {
  const [text, setText] = useState('');

  const handleSubmit = async () => {
    const trimmed = text.trim();
    if (!trimmed || disabled) return;
    setText('');
    await onSend(trimmed);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void handleSubmit();
    }
  };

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
          <textarea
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
            <Button variant="ghost" size="sm" iconOnly disabled={disabled} aria-label="Mais opções">
              <Icon name="Plus" size="sm" />
            </Button>
            <Button variant="ghost" size="sm" disabled={disabled}>
              <Icon name="Folder" size="sm" /> Anexar
            </Button>
            <div style={{ flex: 1 }} />
            <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>{costHint}</span>
            <Button variant="primary" size="sm" onClick={() => void handleSubmit()} disabled={disabled || text.trim().length === 0}>
              <Icon name="Send" size="sm" /> Enviar
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

import { type KeyboardEvent, useRef, useState } from 'react';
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
  /** Called with the trimmed text when the user sends. */
  onSend: (text: string, attachments: ChatComposerAttachment[]) => void | Promise<void>;
  /** Disables the composer (e.g. while streaming or when no conversation is active). */
  disabled?: boolean;
  /** Optional override for the textarea placeholder. */
  placeholder?: string;
}

const PLUS_MENU_ITEMS = [
  { id: 'context', label: 'Inserir contexto', disabled: true },
  { id: 'skill', label: 'Adicionar skill', disabled: true },
  { id: 'template', label: 'Usar template', disabled: true },
] as const;

function extractExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx < 0 || idx === name.length - 1) return '';
  return name.slice(idx + 1).toLowerCase();
}

/** Very rough client-side cost estimate: ~4 chars per token, $0.000002 per token. */
function estimateCost(text: string): string {
  const chars = text.length;
  if (chars === 0) return '~$0.00';
  const tokens = chars / 4;
  const usd = tokens * 0.000002;
  return `~$${usd.toFixed(2)} estimado`;
}

/**
 * ChatComposer — bottom composer card with textarea, attachment preview,
 * `+` menu, cost hint and primary Send button. Submits on click or Enter
 * (Shift+Enter inserts newline).
 *
 * TODO(attachments): upload wiring vs backend. Today the files stay in the
 * pending message only; no multipart upload is sent.
 */
export function ChatComposer({ onSend, disabled = false, placeholder = 'Pergunte algo… · Enter para enviar' }: ChatComposerProps) {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<ChatComposerAttachment[]>([]);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async () => {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || disabled) return;
    setText('');
    setAttachments([]);
    await onSend(trimmed, attachments);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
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

  const costHint = estimateCost(text);
  const canSend = !disabled && (text.trim().length > 0 || attachments.length > 0);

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
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              disabled={disabled}
              onClick={() => setPlusMenuOpen((o) => !o)}
              aria-label="Mais opções"
              aria-haspopup="menu"
              aria-expanded={plusMenuOpen}
            >
              <Icon name="Plus" size="sm" />
            </Button>
            {plusMenuOpen && (
              <div
                role="menu"
                style={{
                  position: 'absolute',
                  bottom: 'calc(100% + 6px)',
                  left: 0,
                  background: 'var(--lk-panel)',
                  border: '1px solid var(--lk-border-strong)',
                  borderRadius: 8,
                  boxShadow: 'var(--lk-sh-3)',
                  padding: 4,
                  minWidth: 180,
                  zIndex: 90,
                }}
              >
                {PLUS_MENU_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={() => setPlusMenuOpen(false)}
                    style={{
                      display: 'flex',
                      width: '100%',
                      padding: '6px 10px',
                      border: 0,
                      background: 'transparent',
                      textAlign: 'left',
                      fontSize: 12.5,
                      color: item.disabled ? 'var(--lk-fg-4)' : 'var(--lk-fg)',
                      cursor: item.disabled ? 'not-allowed' : 'pointer',
                      borderRadius: 6,
                      fontFamily: 'inherit',
                    }}
                    title={item.disabled ? 'Em breve' : undefined}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
            <Button variant="ghost" size="sm" disabled={disabled} onClick={() => fileInputRef.current?.click()} aria-label="Anexar arquivo">
              <Icon name="Folder" size="sm" /> Anexar
            </Button>
            <input ref={fileInputRef} type="file" multiple hidden onChange={handleFilesSelected} aria-hidden="true" tabIndex={-1} />
            <div style={{ flex: 1 }} />
            <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>{costHint}</span>
            <Button variant="primary" size="sm" onClick={() => void handleSubmit()} disabled={!canSend}>
              <Icon name="Send" size="sm" /> Enviar
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

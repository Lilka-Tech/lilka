import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';

export interface RenameDialogProps {
  isOpen: boolean;
  initialValue: string;
  isPending?: boolean;
  errorMessage?: string | null;
  onCancel: () => void;
  onConfirm: (nextTitle: string) => void;
}

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0, 0, 0, 0.35)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 9500,
};

const dialogStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 12,
  boxShadow: 'var(--lk-sh-3)',
  padding: 20,
  width: 'min(90vw, 400px)',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  position: 'relative',
};

/**
 * RenameDialog — small modal with a single text input used to rename a
 * conversation. Kept local to the chat feature (the shared ConfirmDialog does
 * not accept a free-form input).
 */
export function RenameDialog({ isOpen, initialValue, isPending = false, errorMessage = null, onCancel, onConfirm }: RenameDialogProps) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) setValue(initialValue);
  }, [isOpen, initialValue]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPending) onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isPending, onCancel]);

  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => inputRef.current?.select());
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const trimmed = value.trim();
  const canConfirm = !isPending && trimmed.length > 0 && trimmed !== initialValue.trim();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirm) return;
    onConfirm(trimmed);
  };

  return (
    <div style={overlayStyle} role="dialog" aria-modal="true" aria-labelledby="rename-dialog-title">
      <button
        type="button"
        aria-label="Fechar diálogo"
        onClick={() => {
          if (!isPending) onCancel();
        }}
        style={{ position: 'absolute', inset: 0, border: 0, background: 'transparent', cursor: 'default' }}
      />
      <form onSubmit={handleSubmit} style={dialogStyle}>
        <div id="rename-dialog-title" style={{ fontSize: 15, fontWeight: 600, color: 'var(--lk-fg)' }}>
          Renomear conversa
        </div>
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={isPending}
          aria-label="Novo título"
          style={{
            padding: '8px 10px',
            border: '1px solid var(--lk-border)',
            borderRadius: 8,
            background: 'var(--lk-bg-2)',
            color: 'var(--lk-fg)',
            fontSize: 13,
          }}
          maxLength={200}
        />
        {errorMessage && (
          <div style={{ fontSize: 12, color: 'var(--lk-danger, #c53030)' }} role="alert">
            {errorMessage}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={isPending} type="button">
            Cancelar
          </Button>
          <Button variant="primary" size="sm" disabled={!canConfirm} type="submit">
            {isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </div>
      </form>
    </div>
  );
}

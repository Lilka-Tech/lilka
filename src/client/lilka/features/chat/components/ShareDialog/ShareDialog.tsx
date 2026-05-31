import { type CSSProperties, useEffect } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';

export interface ShareDialogProps {
  isOpen: boolean;
  onClose: () => void;
  conversationId: string;
  onToast: (message: string) => void;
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
  width: 'min(90vw, 480px)',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

export function ShareDialog({ isOpen, onClose, conversationId, onToast }: ShareDialogProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div style={overlayStyle} role="dialog" aria-modal="true" aria-labelledby="share-dialog-title">
      <button
        type="button"
        aria-label="Fechar diálogo"
        onClick={onClose}
        style={{ position: 'absolute', inset: 0, border: 0, background: 'transparent', cursor: 'default' }}
      />
      <div style={{ ...dialogStyle, position: 'relative' }}>
        <div id="share-dialog-title" style={{ fontSize: 15, fontWeight: 600, color: 'var(--lk-fg)' }}>
          Compartilhar conversa
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--lk-fg-3)' }}>
          Compartilhamento por link ainda não está disponível neste build local. Conversa selecionada: {conversationId}.
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Fechar
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={() => {
              onToast('Compartilhamento indisponível neste build local');
              onClose();
            }}
          >
            <Icon name="Split" size="sm" /> Entendi
          </Button>
        </div>
      </div>
    </div>
  );
}

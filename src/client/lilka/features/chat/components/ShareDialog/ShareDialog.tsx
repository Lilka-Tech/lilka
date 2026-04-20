import { type CSSProperties, useEffect, useMemo, useState } from 'react';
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

/**
 * ShareDialog — generates a pseudo share URL for the conversation and copies
 * it to clipboard. Backend share endpoint does not exist yet, so the link is
 * a deterministic pseudo id (not resolvable by the server).
 * TODO(share): replace the pseudo token with a server-issued share token once
 * `conversationRouter.createShareLink` exists.
 */
export function ShareDialog({ isOpen, onClose, conversationId, onToast }: ShareDialogProps) {
  // Pseudo share id is stable per opening of the dialog.
  const shareId = useMemo(() => {
    if (!isOpen) return '';
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID();
    }
    return `share-${conversationId}-${Date.now()}`;
  }, [isOpen, conversationId]);

  const shareUrl = useMemo(() => {
    if (!shareId) return '';
    if (typeof window === 'undefined') return `/chat/shared/${shareId}`;
    return `${window.location.origin}/chat/shared/${shareId}`;
  }, [shareId]);

  const [copying, setCopying] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    setCopying(true);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const ta = document.createElement('textarea');
        ta.value = shareUrl;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      onToast('Link copiado');
      onClose();
    } catch {
      onToast('Falha ao copiar o link');
    } finally {
      setCopying(false);
    }
  };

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
          O link abaixo pode ser compartilhado. Ainda é um link provisório — a publicação real depende do backend.
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            readOnly
            value={shareUrl}
            aria-label="URL para compartilhar"
            style={{
              flex: 1,
              padding: '6px 10px',
              border: '1px solid var(--lk-border)',
              borderRadius: 8,
              background: 'var(--lk-bg-2)',
              color: 'var(--lk-fg)',
              fontFamily: 'var(--lk-ff-mono)',
              fontSize: 12,
            }}
            onFocus={(e) => e.currentTarget.select()}
          />
          <Button variant="primary" size="sm" onClick={() => void handleCopy()} disabled={copying}>
            <Icon name="Copy" size="sm" /> {copying ? 'Copiando…' : 'Copiar'}
          </Button>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Fechar
          </Button>
        </div>
      </div>
    </div>
  );
}

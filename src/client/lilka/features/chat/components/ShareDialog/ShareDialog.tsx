import { type CSSProperties, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { trpc } from '@/client/lilka/service';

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
 * ShareDialog — generates a real share link via `conversationRouter.createShareLink`.
 * Backend issues an opaque token, snapshots the conversation, and returns a
 * TTL. The link is auto-revoked if the original conversation is edited
 * (see AppendMessageUseCase).
 */
export function ShareDialog({ isOpen, onClose, conversationId, onToast }: ShareDialogProps) {
  const createShareLinkMutation = trpc.conversationRouter.createShareLink.useMutation();
  const [shareState, setShareState] = useState<{ token: string; expiresAt: Date } | null>(null);
  const [copying, setCopying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setShareState(null);
      setError(null);
      return;
    }
    setError(null);
    createShareLinkMutation
      .mutateAsync({ conversationId })
      .then((result) => {
        setShareState({ token: result.token, expiresAt: new Date(result.expiresAt) });
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
      });
    // biome-ignore lint/correctness/useExhaustiveDependencies: re-create only on open/conversation change
  }, [isOpen, conversationId, createShareLinkMutation.mutateAsync]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const shareUrl = shareState ? (typeof window === 'undefined' ? `/share/${shareState.token}` : `${window.location.origin}/share/${shareState.token}`) : '';

  const handleCopy = async () => {
    if (!shareUrl) return;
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

  const loading = createShareLinkMutation.isPending;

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
          {shareState
            ? `Link válido até ${shareState.expiresAt.toLocaleDateString()}. Qualquer edição futura na conversa revoga este link automaticamente.`
            : 'Gerando um snapshot da conversa…'}
        </div>
        {error && <div style={{ fontSize: 12, color: 'var(--lk-err)' }}>{error}</div>}
        {shareState && (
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
        )}
        {loading && <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Gerando link…</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Fechar
          </Button>
        </div>
      </div>
    </div>
  );
}

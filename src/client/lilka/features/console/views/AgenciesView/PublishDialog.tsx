import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';

export interface PublishDialogProps {
  agencyId: string;
  agencyName: string;
  currentVersionLabel: string | null;
  nextVersionLabel: string;
  authorName: string;
  onClose: () => void;
  onPublished?: (versionId: string) => void;
}

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.45)',
  display: 'grid',
  placeItems: 'center',
  padding: 16,
  overflow: 'auto',
  zIndex: 70,
};

const modalStyle: CSSProperties = {
  width: 440,
  maxWidth: '92vw',
  maxHeight: 'calc(100dvh - 32px)',
  minHeight: 0,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  zIndex: 1,
  overflow: 'hidden',
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const modalBodyStyle: CSSProperties = {
  flex: '1 1 auto',
  minHeight: 0,
  overflowY: 'auto',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const fieldLabels: Record<string, string> = {
  agencyId: 'agência',
  versionLabel: 'versão',
  message: 'mensagem',
  authorName: 'autor',
};

function formatField(path: unknown): string | null {
  if (!Array.isArray(path) || path.length === 0) return null;
  const key = String(path[0]);
  return fieldLabels[key] ?? key;
}

function sanitizePublishError(error: unknown): string {
  const fallback = 'Não foi possível publicar a versão. Revise os campos e tente novamente.';
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : null;
  if (!raw) return fallback;

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed) && parsed.length > 0) {
      const first = parsed[0] as { message?: unknown; path?: unknown };
      const message = typeof first.message === 'string' && first.message.trim() ? first.message.trim() : null;
      const field = formatField(first.path);
      if (field && message) return `Revise o campo ${field}: ${message}.`;
      if (message) return `Revise os dados da publicação: ${message}.`;
    }
  } catch {
    /* not a serialized Zod issue list */
  }

  if (/invalid input|zod|validation|too_small|too_big|invalid_type/i.test(raw)) return fallback;
  return raw;
}

/**
 * PublishDialog — confirmation modal for `agencyVersionRouter.createVersion`.
 * Requires a `message` (1..500) per the DTO; `authorName` is pulled from the
 * user profile upstream. `versionLabel` is derived client-side as
 * `v${versions.length + 1}` when the current list loads — sent as the optional
 * `versionLabel` field of the DTO.
 */
export function PublishDialog({ agencyId, agencyName, currentVersionLabel, nextVersionLabel, authorName, onClose, onPublished }: PublishDialogProps) {
  const utils = trpc.useUtils();
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const createVersion = trpc.agencyVersionRouter.createVersion.useMutation({
    onSuccess: (v) => {
      utils.agencyVersionRouter.queryVersionsByAgency.invalidate({ agencyId });
      onPublished?.(v.id);
      onClose();
    },
    onError: (err) => {
      setErrorMessage(sanitizePublishError(err));
    },
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !createVersion.isPending) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, createVersion.isPending]);

  const handleConfirm = () => {
    setErrorMessage(null);
    const trimmed = message.trim();
    if (trimmed.length === 0) {
      setErrorMessage('Descreva rapidamente o que mudou nesta versão.');
      return;
    }
    createVersion.mutate({
      agencyId,
      versionLabel: nextVersionLabel,
      message: trimmed,
      authorName: authorName.trim() || 'Você',
    });
  };

  const prompt = currentVersionLabel
    ? `Publicar ${nextVersionLabel} sobre ${currentVersionLabel}?`
    : `Publicar a primeira versão (${nextVersionLabel}) desta agência?`;

  return (
    <div style={backdropStyle}>
      <button
        type="button"
        aria-label="Fechar diálogo de publicação"
        onClick={() => !createVersion.isPending && onClose()}
        disabled={createVersion.isPending}
        style={backdropButtonStyle}
      />
      <div style={modalStyle} role="dialog" aria-modal="true" aria-label="Publicar versão da agência">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
          <Icon name="Check" size="sm" />
          <div style={{ fontWeight: 600, fontSize: 13 }}>{prompt}</div>
        </div>

        <div style={modalBodyStyle}>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
            Cria uma versão imutável do flow atual de <strong style={{ color: 'var(--lk-fg)' }}>{agencyName}</strong>.
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Mensagem</span>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Ex.: ajuste de prompt do analista, reordenei steps."
              maxLength={500}
              style={{ ...inputStyle, padding: '10px 12px', height: 'auto', resize: 'vertical', fontSize: 12 }}
            />
          </label>

          {errorMessage && <div style={{ color: 'var(--lk-err)', fontSize: 12 }}>{errorMessage}</div>}
        </div>

        <div style={{ padding: 12, borderTop: '1px solid var(--lk-border)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Button size="sm" onClick={onClose} disabled={createVersion.isPending}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} onClick={handleConfirm} disabled={createVersion.isPending}>
            {createVersion.isPending ? 'Publicando…' : `Publicar ${nextVersionLabel}`}
          </Button>
        </div>
      </div>
    </div>
  );
}

// @ts-nocheck
import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';

export interface NewAgencyDialogProps {
  onClose: () => void;
  onCreated?: (agencyId: string) => void;
}

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.45)',
  display: 'grid',
  placeItems: 'center',
  padding: 16,
  overflow: 'auto',
  zIndex: 75,
};

const modalStyle: CSSProperties = {
  width: 480,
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

/**
 * NewAgencyDialog — minimal form backing `agencyRouter.createAgency`.
 * `name` + `description` are both required by the DTO (min 1). On success we
 * invalidate the agencies list and surface the new id so the caller can
 * auto-select it.
 */
export function NewAgencyDialog({ onClose, onCreated }: NewAgencyDialogProps) {
  const utils = trpc.useUtils();
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('');
  const [description, setDescription] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const createAgency = trpc.agencyRouter.createAgency.useMutation({
    onSuccess: (agency) => {
      utils.agencyRouter.queryAgencies.invalidate();
      if (agency?.id) onCreated?.(agency.id);
      onClose();
    },
    onError: (err) => {
      setErrorMessage(err.message ?? 'Erro ao criar agência.');
    },
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !createAgency.isPending) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, createAgency.isPending]);

  const handleSubmit = () => {
    setErrorMessage(null);
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    if (!trimmedName) {
      setErrorMessage('Nome é obrigatório.');
      return;
    }
    if (!trimmedDescription) {
      setErrorMessage('Descrição é obrigatória.');
      return;
    }
    createAgency.mutate({
      name: trimmedName,
      emoji: emoji.trim() || undefined,
      description: trimmedDescription,
    });
  };

  return (
    <div style={backdropStyle}>
      <button
        type="button"
        aria-label="Fechar diálogo"
        onClick={() => !createAgency.isPending && onClose()}
        disabled={createAgency.isPending}
        style={backdropButtonStyle}
      />
      <div style={modalStyle} role="dialog" aria-modal="true" aria-label="Nova agência">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
          <Icon name="Agency" size="sm" />
          <div style={{ fontWeight: 600, fontSize: 13 }}>Nova agência</div>
        </div>

        <div style={modalBodyStyle}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Nome</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Pesquisa de mercado" style={inputStyle} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Emoji</span>
            <input value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="Opcional" maxLength={16} style={inputStyle} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Descrição</span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="O que esta agência faz?"
              style={{ ...inputStyle, padding: '10px 12px', height: 'auto', resize: 'vertical', fontSize: 12 }}
            />
          </label>

          {errorMessage && <div style={{ color: 'var(--lk-err)', fontSize: 12 }}>{errorMessage}</div>}
        </div>

        <div style={{ padding: 12, borderTop: '1px solid var(--lk-border)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Button size="sm" onClick={onClose} disabled={createAgency.isPending}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={handleSubmit} disabled={createAgency.isPending}>
            {createAgency.isPending ? 'Criando…' : 'Criar agência'}
          </Button>
        </div>
      </div>
    </div>
  );
}

import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';

/* ------------------------------------------------------------------ */
/*  Props                                                              */
/* ------------------------------------------------------------------ */

export interface AgencyConfigDrawerProps {
  agencyId: string;
  onClose: () => void;
  onSaved?: () => void;
}

/* ------------------------------------------------------------------ */
/*  Styles (same drawer pattern as JsonDrawer)                         */
/* ------------------------------------------------------------------ */

const backdropStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.35)',
  display: 'flex',
  justifyContent: 'flex-end',
  zIndex: 60,
};

const panelStyle: CSSProperties = {
  width: 560,
  maxWidth: '95vw',
  height: '100%',
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  boxShadow: 'var(--lk-sh-pop)',
  position: 'relative',
  zIndex: 1,
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

/**
 * AgencyConfigDrawer — right-side drawer with the agency config form
 * (name, emoji, description). Reuses the same form logic as
 * `AgencyConfigTab` from `AgenciesView.tsx`.
 *
 * Requirements: 2.3, 2.4
 */
export function AgencyConfigDrawer({ agencyId, onClose, onSaved }: AgencyConfigDrawerProps) {
  return (
    <div style={backdropStyle}>
      <button type="button" aria-label="Fechar configuração" onClick={onClose} style={backdropButtonStyle} />
      <div style={panelStyle} role="dialog" aria-modal="true" aria-label="Configuração da agência">
        <AgencyConfigPanel agencyId={agencyId} onSaved={onSaved} onClose={onClose} />
      </div>
    </div>
  );
}

export function AgencyConfigPanel({ agencyId, onClose, onSaved }: AgencyConfigDrawerProps) {
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: agencyId });
  const agency = agencyQuery.data ?? null;

  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('');
  const [description, setDescription] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const updateAgency = trpc.agencyRouter.updateAgency.useMutation({
    onSuccess: () => {
      setSavedMessage('Configuração salva.');
      onSaved?.();
    },
    onError: (err) => setErrorMessage(err.message || 'Falha ao atualizar agência.'),
  });

  /* Sync form fields when agency data loads or changes */
  useEffect(() => {
    if (!agency) return;
    setName(agency.name);
    setEmoji(agency.emoji ?? '');
    setDescription(agency.description);
    setErrorMessage(null);
    setSavedMessage(null);
  }, [agency]);

  /* Close on Escape */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleDiscard = () => {
    if (!agency) return;
    setName(agency.name);
    setEmoji(agency.emoji ?? '');
    setDescription(agency.description);
    setErrorMessage(null);
    setSavedMessage(null);
  };

  const handleSave = () => {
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
    setErrorMessage(null);
    setSavedMessage(null);
    updateAgency.mutate({
      id: agencyId,
      name: trimmedName,
      emoji: emoji.trim() || null,
      description: trimmedDescription,
    });
  };

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
        <Icon name="Settings" size="sm" />
        <div style={{ fontWeight: 600, fontSize: 13 }}>Configuração</div>
        <div style={{ flex: 1 }} />
        {onClose && <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="X" size="sm" />} onClick={onClose} aria-label="Fechar" />}
      </div>

      <div style={{ flex: 1, overflow: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {agencyQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando…</div>}

        {agency && (
          <>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Nome</span>
              <input value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Emoji</span>
              <input value={emoji} onChange={(e) => setEmoji(e.target.value)} maxLength={16} style={inputStyle} />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Descrição</span>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                style={{ ...inputStyle, padding: '10px 12px', minHeight: 110, height: 'auto', resize: 'vertical', fontSize: 12 }}
              />
            </label>

            {errorMessage && <div style={{ color: 'var(--lk-err)', fontSize: 12 }}>{errorMessage}</div>}
            {savedMessage && <div style={{ color: 'var(--lk-ok)', fontSize: 12 }}>{savedMessage}</div>}
          </>
        )}
      </div>

      <div style={{ padding: 12, borderTop: '1px solid var(--lk-border)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <Button size="sm" disabled={updateAgency.isPending} onClick={handleDiscard}>
          Descartar
        </Button>
        <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} onClick={handleSave} disabled={updateAgency.isPending}>
          {updateAgency.isPending ? 'Salvando…' : 'Salvar'}
        </Button>
      </div>
    </>
  );
}

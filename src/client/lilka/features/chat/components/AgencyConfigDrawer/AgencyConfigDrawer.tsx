import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { AGENCY_HARNESS_EXPLANATION, AGENCY_WORKFLOW_EXPLANATION } from '@/client/lilka/features/agencies/agencyPresentation';
import { AgencyHarnessUsageCard } from '@/client/lilka/features/console/views/AgenciesView/AgencyHarnessUsageCard';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import { DrawerShell } from '../DrawerShell';

/* ------------------------------------------------------------------ */
/*  Props                                                              */
/* ------------------------------------------------------------------ */

export interface AgencyConfigDrawerProps {
  agencyId: string;
  onClose: () => void;
  onSaved?: () => void;
}

/**
 * AgencyConfigDrawer — right-side drawer with the agency config form
 * (name, emoji, description). Reuses the same form logic as
 * `AgencyConfigTab` from `AgenciesView.tsx`.
 *
 * Requirements: 2.3, 2.4
 */
export function AgencyConfigDrawer({ agencyId, onClose, onSaved }: AgencyConfigDrawerProps) {
  return (
    <DrawerShell title="Configuração" icon="Settings" ariaLabel="Configuração da agência" closeBackdropLabel="Fechar configuração" onClose={onClose}>
      <AgencyConfigPanel agencyId={agencyId} onSaved={onSaved} onClose={onClose} />
    </DrawerShell>
  );
}

export interface AgencyConfigPanelProps {
  agencyId: string;
  onClose?: () => void;
  onSaved?: () => void;
  onRequestDelete?: () => void;
  /** Embedded workshop panel hides drawer-oriented copy and uses a flatter layout. */
  variant?: 'drawer' | 'embedded';
}

export function AgencyConfigPanel({ agencyId, onSaved, onClose: _onClose, onRequestDelete, variant = 'drawer' }: AgencyConfigPanelProps) {
  const embedded = variant === 'embedded';
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: agencyId });
  const agency = (agencyQuery.data ?? null) as AgencyResponse | null;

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
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          padding: embedded ? '20px clamp(16px, 4vw, 28px)' : 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          maxWidth: embedded ? 760 : undefined,
          margin: embedded ? '0 auto' : undefined,
          width: embedded ? '100%' : undefined,
          boxSizing: 'border-box',
        }}
      >
        {!embedded ? (
          <>
            <InlineStatus compact>{AGENCY_WORKFLOW_EXPLANATION}</InlineStatus>
            <InlineStatus compact>{AGENCY_HARNESS_EXPLANATION}</InlineStatus>
          </>
        ) : (
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--lk-fg-3)' }}>
            Metadados globais da agência. Projetos vinculam este workflow no Harness para expor execução em Chat e Cowork.
          </p>
        )}

        {agencyQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando configuração da agência.</div>}
        {agencyQuery.isError && (
          <div style={{ border: '1px solid var(--lk-err)', borderRadius: 8, padding: 12, color: 'var(--lk-err)', fontSize: 12, lineHeight: 1.5 }}>
            Não foi possível carregar a configuração. Feche o painel e tente abrir a agência novamente.
          </div>
        )}

        {agency && (
          <>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Nome da agência</span>
              <input value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} aria-invalid={errorMessage === 'Nome é obrigatório.'} />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Ícone opcional</span>
              <input value={emoji} onChange={(e) => setEmoji(e.target.value)} maxLength={16} style={inputStyle} placeholder="Emoji ou símbolo curto" />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>
                Descrição da agência
              </span>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                aria-invalid={errorMessage === 'Descrição é obrigatória.'}
                style={{ ...inputStyle, padding: '10px 12px', minHeight: 110, height: 'auto', resize: 'vertical', fontSize: 12 }}
              />
            </label>

            {errorMessage && <div style={{ color: 'var(--lk-err)', fontSize: 12 }}>{errorMessage}</div>}
            {savedMessage && <div style={{ color: 'var(--lk-ok)', fontSize: 12 }}>{savedMessage}</div>}

            <AgencyHarnessUsageCard agencyId={agencyId} />
          </>
        )}
      </div>

      <div
        style={{
          padding: 12,
          borderTop: '1px solid var(--lk-border)',
          display: 'flex',
          gap: 8,
          justifyContent: embedded && onRequestDelete ? 'space-between' : 'flex-end',
          flexWrap: 'wrap',
        }}
      >
        {embedded && onRequestDelete ? (
          <Button size="sm" leftIcon={<Icon name="Trash" size="sm" />} onClick={onRequestDelete} disabled={!agency}>
            Excluir agência
          </Button>
        ) : null}
        <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
          <Button size="sm" disabled={updateAgency.isPending || !agency} onClick={handleDiscard}>
            Descartar alterações
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} onClick={handleSave} disabled={updateAgency.isPending || !agency}>
            {updateAgency.isPending ? 'Salvando...' : 'Salvar configuração'}
          </Button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { AGENCY_HARNESS_EXPLANATION, AGENCY_WORKFLOW_EXPLANATION } from '@/client/lilka/features/agencies/agencyPresentation';
import { AgencyHarnessUsageCard } from '@/client/lilka/features/console/views/AgenciesView/AgencyHarnessUsageCard';
import { t as uiText } from '@/client/lilka/i18n';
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
 * (name and description). Reuses the same form logic as
 * `AgencyConfigTab` from `AgenciesView.tsx`.
 *
 * Requirements: 2.3, 2.4
 */
export function AgencyConfigDrawer({ agencyId, onClose, onSaved }: AgencyConfigDrawerProps) {
  return (
    <DrawerShell
      title={uiText('chat.settings.cfe85a')}
      icon="Settings"
      ariaLabel={uiText('chat.agency.settings.82fd69')}
      closeBackdropLabel={uiText('chat.close.settings.139d90')}
      onClose={onClose}
    >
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
  const utils = trpc.useUtils();
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: agencyId });
  const agency = (agencyQuery.data ?? null) as AgencyResponse | null;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const updateAgency = trpc.agencyRouter.updateAgency.useMutation({
    onSuccess: (updatedAgency) => {
      utils.agencyRouter.queryAgencyById.setData({ id: agencyId }, updatedAgency);
      void utils.agencyRouter.queryAgencies.invalidate();
      void utils.agencyRouter.queryAgenciesByIds.invalidate();
      if (updatedAgency.projectId) {
        void utils.agencyRouter.queryAgenciesByProject.invalidate({ projectId: updatedAgency.projectId });
      }
      setSavedMessage(uiText('chat.settings.saved.5bc006'));
      onSaved?.();
    },
    onError: (err) => setErrorMessage(err.message || uiText('chat.could.not.update.the.agency.f43ba1')),
  });

  /* Sync form fields when agency data loads or changes */
  useEffect(() => {
    if (!agency) return;
    setName(agency.name);
    setDescription(agency.description);
    setErrorMessage(null);
    setSavedMessage(null);
  }, [agency]);

  const handleDiscard = () => {
    if (!agency) return;
    setName(agency.name);
    setDescription(agency.description);
    setErrorMessage(null);
    setSavedMessage(null);
  };

  const handleSave = () => {
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    if (!trimmedName) {
      setErrorMessage(uiText('chat.name.is.required.689246'));
      return;
    }
    if (!trimmedDescription) {
      setErrorMessage(uiText('chat.description.is.required.48615f'));
      return;
    }
    setErrorMessage(null);
    setSavedMessage(null);
    updateAgency.mutate({
      id: agencyId,
      name: trimmedName,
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
            {uiText('chat.project.agency.settings.run.the.workflow.in.work.and.e711be')}
          </p>
        )}

        {agencyQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>{uiText('chat.loading.agency.settings.8bbd2a')}</div>}
        {agencyQuery.isError && (
          <div style={{ border: '1px solid var(--lk-err)', borderRadius: 8, padding: 12, color: 'var(--lk-err)', fontSize: 12, lineHeight: 1.5 }}>
            {uiText('chat.could.not.load.settings.close.the.panel.and.try.4aa7f4')}
          </div>
        )}

        {agency && (
          <>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>
                {uiText('chat.agency.name.0fde44')}
              </span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={inputStyle}
                aria-invalid={errorMessage === uiText('chat.name.is.required.689246')}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>
                {uiText('chat.agency.description.e16283')}
              </span>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                aria-invalid={errorMessage === uiText('chat.description.is.required.48615f')}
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
            {uiText('chat.delete.agency.c1e414')}
          </Button>
        ) : null}
        <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
          <Button size="sm" disabled={updateAgency.isPending || !agency} onClick={handleDiscard}>
            {uiText('chat.discard.changes.b86c89')}
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} onClick={handleSave} disabled={updateAgency.isPending || !agency}>
            {updateAgency.isPending ? uiText('common.saving') : uiText('chat.save.settings.7b62aa')}
          </Button>
        </div>
      </div>
    </div>
  );
}

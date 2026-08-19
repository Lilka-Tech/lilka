import { useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { ActionMenu } from '@/client/lilka/features/chat/components/ActionMenu';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { harnessEntityGridStyle, harnessLinkedEntityActionsStyle, harnessLinkedEntityHeaderStyle, harnessLinkedEntityStyle } from '../../harnessUiShared';
import { projectAgenciesPath, projectHarnessWorkshopPath } from '../../projectWorkspaceStorage';

type AgencyItem = { id: string; name: string; description?: string | null; projectId?: string | null };

interface HarnessAgenciesContentProps {
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void; showError: (msg: string) => void };
}

export function HarnessAgenciesContent({ toast }: HarnessAgenciesContentProps) {
  const navigate = useNavigate();
  const { scope, refetch: refetchProject } = useActiveProject();
  const { linkAgency, unlinkAgency } = useProjects();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });
  const agencyTriggerRef = useRef<HTMLButtonElement>(null);
  const projectId = scope?.projectId ?? '';
  const project = scope?.project;
  const linkedAgencies = scope?.linkedAgencies ?? [];
  const agencies = useMemo(() => (agenciesQuery.data ?? []) as AgencyItem[], [agenciesQuery.data]);

  const availableAgencies = useMemo(() => {
    const ids = new Set(project?.linkedAgencyIds ?? []);
    // Project-owned intelligence is imported from Console. Harness only links global resources.
    return agencies.filter((agency) => !ids.has(agency.id) && !agency.projectId);
  }, [agencies, project?.linkedAgencyIds]);

  const handleLinkOrCopyAgency = useCallback(
    (agencyId: string) => {
      const agency = agencies.find((a) => a.id === agencyId);
      if (agency && !agency.projectId) {
        linkAgency.mutate({ projectId, agencyId } as never, {
          onSuccess: () => {
            toast.showSuccess('Agência vinculada ao projeto');
            refetchProject();
          },
          onError: (err) => toast.showError(err.message ?? 'Erro ao vincular agência'),
        });
      }
    },
    [agencies, projectId, linkAgency, refetchProject, toast],
  );

  const mutateProjectRelation = useCallback(
    // biome-ignore lint/suspicious/noExplicitAny: dynamic mutation type
    (mutation: any, payload: { projectId: string; agencyId?: string }, successMessage: string, errorMessage: string) => {
      mutation.mutate(payload as never, {
        onSuccess: () => {
          toast.showSuccess(successMessage);
          refetchProject();
        },
        onError: (err: Error) => toast.showError(err.message ?? errorMessage),
      });
    },
    [refetchProject, toast],
  );

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginBottom: 4 }}>
        {linkedAgencies.length > 0 && (
          <Button variant="default" size="sm" onClick={() => navigate(projectAgenciesPath(projectId))}>
            <Icon name="Grid" size="sm" /> Abrir Agências
          </Button>
        )}
        <ActionMenu
          ariaLabel="Agências disponíveis para vincular"
          items={availableAgencies.map((agency) => ({
            action: agency.id,
            label: agency.name,
          }))}
          onAction={(agencyId) => handleLinkOrCopyAgency(agencyId)}
          trigger={(open, toggle) => (
            <Button ref={agencyTriggerRef} size="sm" onClick={toggle} disabled={availableAgencies.length === 0} aria-haspopup="menu" aria-expanded={open}>
              <Icon name="Plus" size="sm" /> Vincular agência
            </Button>
          )}
        />
      </div>

      <div style={harnessEntityGridStyle}>
        {linkedAgencies.map((agency) => (
          <div key={agency.id} style={harnessLinkedEntityStyle}>
            <div style={harnessLinkedEntityHeaderStyle}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {agency.name}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {agency.description || 'Sem descrição'}
                </div>
              </div>
            </div>
            <div style={harnessLinkedEntityActionsStyle}>
              <Button variant="default" size="sm" onClick={() => navigate(projectAgenciesPath(projectId, agency.id))}>
                <Icon name="Grid" size="sm" /> Ver kanban
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={() =>
                  mutateProjectRelation(unlinkAgency, { projectId, agencyId: agency.id }, 'Agência desvinculada do projeto', 'Erro ao desvincular agência')
                }
                style={{ color: '#fff', background: 'var(--lk-err)', borderColor: 'var(--lk-err)' }}
              >
                <Icon name="X" size="sm" /> Desvincular
              </Button>
            </div>
          </div>
        ))}
      </div>

      {linkedAgencies.length === 0 && (
        <EmptyState
          icon="Agency"
          title="Nenhuma agência vinculada"
          description={
            availableAgencies.length > 0
              ? 'Vincule uma agência para executar e monitorar workflows na aba Agências.'
              : 'Crie agências no Workshop antes de vinculá-las a este projeto.'
          }
          density="inline"
          role="note"
          actions={
            availableAgencies.length > 0
              ? [{ label: 'Vincular agência', variant: 'primary', onClick: () => agencyTriggerRef.current?.click() }]
              : [{ label: 'Ir para Workshop', variant: 'primary', onClick: () => navigate(projectHarnessWorkshopPath(projectId, 'agencies')) }]
          }
        />
      )}
    </>
  );
}

import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { harnessEntityGridStyle, harnessLinkedEntityActionsStyle, harnessLinkedEntityHeaderStyle, harnessLinkedEntityStyle } from '../../harnessUiShared';
import { projectAgenciesPath, projectHarnessWorkshopPath } from '../../projectWorkspaceStorage';

interface HarnessAgenciesContentProps {
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void; showError: (msg: string) => void };
}

export function HarnessAgenciesContent({ toast }: HarnessAgenciesContentProps) {
  const navigate = useNavigate();
  const { scope, refetch: refetchProject } = useActiveProject();
  const { unlinkAgency } = useProjects();
  const projectId = scope?.projectId ?? '';
  const linkedAgencies = scope?.linkedAgencies ?? [];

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
      {linkedAgencies.length > 0 ? (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginBottom: 4 }}>
          <Button variant="default" size="sm" onClick={() => navigate(projectAgenciesPath(projectId))}>
            <Icon name="Grid" size="sm" /> Abrir no Broker
          </Button>
        </div>
      ) : null}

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
                variant="ghost"
                size="sm"
                onClick={() =>
                  mutateProjectRelation(unlinkAgency, { projectId, agencyId: agency.id }, 'Agência desvinculada do projeto', 'Erro ao desvincular agência')
                }
                style={{ color: 'var(--lk-err)' }}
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
          description="Crie ou importe agências no Workshop para executar e monitorar workflows no Broker."
          density="inline"
          role="note"
          actions={[{ label: 'Ir para Workshop', variant: 'primary', onClick: () => navigate(projectHarnessWorkshopPath(projectId, 'agencies')) }]}
        />
      )}
    </>
  );
}

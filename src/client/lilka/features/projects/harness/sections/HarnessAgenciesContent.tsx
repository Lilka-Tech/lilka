import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { t as uiText } from '@/client/lilka/i18n';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { harnessEntityGridStyle, harnessLinkedEntityActionsStyle, harnessLinkedEntityHeaderStyle, harnessLinkedEntityStyle } from '../../harnessUiShared';
import { projectAgenciesPath, projectHarnessWorkshopPath } from '../../projectWorkspaceStorage';
import styles from '../HarnessEditorial.module.css';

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
            <Icon name="Grid" size="sm" /> {uiText('projects.open.in.broker.97fb69')}
          </Button>
        </div>
      ) : null}

      <div style={harnessEntityGridStyle}>
        {linkedAgencies.map((agency) => (
          <div key={agency.id} className={styles.entityRow} style={harnessLinkedEntityStyle}>
            <div style={harnessLinkedEntityHeaderStyle}>
              <span className={styles.entityIcon}>
                <Icon name="Agency" size="sm" />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {agency.name}
                </div>
                <div style={{ fontSize: 12, lineHeight: 1.5, marginTop: 4, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>
                  {agency.description || uiText('console.no.description.583d8a')}
                </div>
              </div>
            </div>
            <div style={harnessLinkedEntityActionsStyle}>
              <Button variant="default" size="sm" onClick={() => navigate(projectAgenciesPath(projectId, agency.id))}>
                <Icon name="Grid" size="sm" /> {uiText('components.view.kanban.294890')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  mutateProjectRelation(
                    unlinkAgency,
                    { projectId, agencyId: agency.id },
                    uiText('projects.agency.unlinked.from.project.df1526'),
                    uiText('projects.failed.to.unlink.agency.d9fe66'),
                  )
                }
                style={{ color: 'var(--lk-err)' }}
              >
                <Icon name="X" size="sm" /> {uiText('components.unlink.cfb7f1')}
              </Button>
            </div>
          </div>
        ))}
      </div>

      {linkedAgencies.length === 0 && (
        <EmptyState
          icon="Agency"
          title={uiText('projects.no.linked.agencies.ff8a85')}
          description={uiText('projects.create.or.import.agencies.in.workshop.to.run.and.d9db3f')}
          density="inline"
          role="note"
          actions={[
            { label: uiText('projects.go.to.workshop.0f011c'), variant: 'primary', onClick: () => navigate(projectHarnessWorkshopPath(projectId, 'agencies')) },
          ]}
        />
      )}
    </>
  );
}

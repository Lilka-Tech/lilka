import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { t as uiText } from '@/client/lilka/i18n';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { harnessEntityGridStyle, harnessLinkedEntityActionsStyle, harnessLinkedEntityHeaderStyle, harnessLinkedEntityStyle } from '../../harnessUiShared';
import { projectHarnessWorkshopPath } from '../../projectWorkspaceStorage';
import styles from '../HarnessEditorial.module.css';

interface HarnessAgentsContentProps {
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void; showError: (msg: string) => void };
}

export function HarnessAgentsContent({ toast }: HarnessAgentsContentProps) {
  const navigate = useNavigate();
  const { scope, refetch: refetchProject } = useActiveProject();
  const { unlinkAgent } = useProjects();
  const projectId = scope?.projectId ?? '';
  const linkedAgents = scope?.linkedAgents ?? [];

  const mutateProjectRelation = useCallback(
    // biome-ignore lint/suspicious/noExplicitAny: dynamic mutation type
    (mutation: any, payload: { projectId: string; agentId?: string }, successMessage: string, errorMessage: string) => {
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
      <div style={harnessEntityGridStyle}>
        {linkedAgents.map((agent) => (
          <div key={agent.id} className={styles.entityRow} style={harnessLinkedEntityStyle}>
            <div style={harnessLinkedEntityHeaderStyle}>
              <span className={styles.entityIcon}>
                <Icon name="Agents" size="sm" />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {agent.name}
                </div>
                <div style={{ fontSize: 12, lineHeight: 1.5, marginTop: 4, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>
                  {agent.description || uiText('console.no.description.583d8a')}
                </div>
              </div>
            </div>
            <div style={harnessLinkedEntityActionsStyle}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  window.confirm(uiText('harness.implementation.unlink', { name: agent.name })) && mutateProjectRelation(
                    unlinkAgent,
                    { projectId, agentId: agent.id },
                    uiText('projects.agent.unlinked.from.project.c45761'),
                    uiText('projects.failed.to.unlink.agent.020fd2'),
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

      {linkedAgents.length === 0 && (
        <EmptyState
          icon="Agents"
          title={uiText('projects.no.linked.agents.f40161')}
          description={uiText('projects.create.or.import.agents.in.workshop.to.make.them.82cc31')}
          density="inline"
          role="note"
          actions={[
            { label: uiText('projects.go.to.workshop.0f011c'), variant: 'primary', onClick: () => navigate(projectHarnessWorkshopPath(projectId, 'agents')) },
          ]}
        />
      )}
    </>
  );
}

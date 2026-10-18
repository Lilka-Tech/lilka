import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { SpotlightCard } from '@/client/lilka/components/react-bits/SpotlightCard/SpotlightCard';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { t as uiText } from '@/client/lilka/i18n';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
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
      <div className={styles.linkedResourceGrid}>
        {linkedAgents.map((agent) => (
          <SpotlightCard key={agent.id} className={styles.linkedResourceCard} role="article" aria-label={agent.name}>
            <div className={styles.linkedResourceBody}>
              <h2 className={styles.linkedResourceTitle} title={agent.name}>
                {agent.name}
              </h2>
              <p className={styles.linkedResourceDescription} title={agent.description || undefined}>
                {agent.description || uiText('console.no.description.583d8a')}
              </p>
            </div>
            <div className={styles.linkedResourceFooter}>
              <Button
                variant="default"
                size="sm"
                onClick={() =>
                  window.confirm(uiText('harness.implementation.unlink', { name: agent.name })) &&
                  mutateProjectRelation(
                    unlinkAgent,
                    { projectId, agentId: agent.id },
                    uiText('projects.agent.unlinked.from.project.c45761'),
                    uiText('projects.failed.to.unlink.agent.020fd2'),
                  )
                }
                className={styles.unlinkResourceButton}
                aria-label={`${uiText('components.unlink.cfb7f1')} ${agent.name}`}
                disabled={unlinkAgent.isPending}
              >
                <Icon name="Trash" size="sm" /> {uiText('components.unlink.cfb7f1')}
              </Button>
            </div>
          </SpotlightCard>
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

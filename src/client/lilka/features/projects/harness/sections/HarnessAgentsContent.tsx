import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { SpotlightCard } from '@/client/lilka/components/react-bits/SpotlightCard/SpotlightCard';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { t as uiText } from '@/client/lilka/i18n';
import { projectHarnessWorkshopPath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import styles from '../HarnessEditorial.module.css';

interface HarnessAgentsContentProps {
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void; showError: (msg: string) => void };
}

export function HarnessAgentsContent({ toast }: HarnessAgentsContentProps) {
  const navigate = useNavigate();
  const { scope, refetch: refetchProject } = useActiveProject();
  const { unlinkAgent } = useProjects();
  const [pendingUnlink, setPendingUnlink] = useState<{ id: string; name: string } | null>(null);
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

  if (linkedAgents.length === 0) {
    return (
      <EmptyState
        icon="Agents"
        title={uiText('projects.no.linked.agents.f40161')}
        description={uiText('projects.create.or.import.agents.in.workshop.to.make.them.82cc31')}
        density="panel"
        role="note"
        actions={[
          { label: uiText('projects.go.to.workshop.0f011c'), variant: 'primary', onClick: () => navigate(projectHarnessWorkshopPath(projectId, 'agents')) },
        ]}
      />
    );
  }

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
                onClick={() => setPendingUnlink({ id: agent.id, name: agent.name })}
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
      <ConfirmDialog
        isOpen={pendingUnlink !== null}
        title={uiText('components.unlink.cfb7f1')}
        message={pendingUnlink ? uiText('harness.implementation.unlink', { name: pendingUnlink.name }) : ''}
        confirmLabel={uiText('components.unlink.cfb7f1')}
        isPending={unlinkAgent.isPending}
        errorMessage={unlinkAgent.error?.message ?? null}
        onConfirm={() => {
          if (!pendingUnlink) return;
          mutateProjectRelation(
            unlinkAgent,
            { projectId, agentId: pendingUnlink.id },
            uiText('projects.agent.unlinked.from.project.c45761'),
            uiText('projects.failed.to.unlink.agent.020fd2'),
          );
          setPendingUnlink(null);
        }}
        onCancel={() => setPendingUnlink(null)}
      />
    </>
  );
}

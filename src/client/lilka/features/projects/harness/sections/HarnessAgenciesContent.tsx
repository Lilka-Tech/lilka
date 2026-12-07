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

interface HarnessAgenciesContentProps {
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void; showError: (msg: string) => void };
}

export function HarnessAgenciesContent({ toast }: HarnessAgenciesContentProps) {
  const navigate = useNavigate();
  const { scope, refetch: refetchProject } = useActiveProject();
  const { unlinkAgency } = useProjects();
  const [pendingUnlink, setPendingUnlink] = useState<{ id: string; name: string } | null>(null);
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

  if (linkedAgencies.length === 0) {
    return (
      <EmptyState
        icon="Agency"
        title={uiText('projects.no.linked.agencies.ff8a85')}
        description={uiText('projects.create.or.import.agencies.in.workshop.to.run.and.d9db3f')}
        density="panel"
        role="note"
        actions={[
          { label: uiText('projects.go.to.workshop.0f011c'), variant: 'primary', onClick: () => navigate(projectHarnessWorkshopPath(projectId, 'agencies')) },
        ]}
      />
    );
  }

  return (
    <>
      <div className={styles.linkedResourceGrid}>
        {linkedAgencies.map((agency) => (
          <SpotlightCard key={agency.id} className={styles.linkedResourceCard} role="article" aria-label={agency.name}>
            <div className={styles.linkedResourceBody}>
              <h2 className={styles.linkedResourceTitle} title={agency.name}>
                {agency.name}
              </h2>
              <p className={styles.linkedResourceDescription} title={agency.description || undefined}>
                {agency.description || uiText('console.no.description.583d8a')}
              </p>
            </div>
            <div className={styles.linkedResourceFooter}>
              <Button
                variant="default"
                size="sm"
                onClick={() => setPendingUnlink({ id: agency.id, name: agency.name })}
                className={styles.unlinkResourceButton}
                aria-label={`${uiText('components.unlink.cfb7f1')} ${agency.name}`}
                disabled={unlinkAgency.isPending}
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
        isPending={unlinkAgency.isPending}
        errorMessage={unlinkAgency.error?.message ?? null}
        onConfirm={() => {
          if (!pendingUnlink) return;
          mutateProjectRelation(
            unlinkAgency,
            { projectId, agencyId: pendingUnlink.id },
            uiText('projects.agency.unlinked.from.project.df1526'),
            uiText('projects.failed.to.unlink.agency.d9fe66'),
          );
          setPendingUnlink(null);
        }}
        onCancel={() => setPendingUnlink(null)}
      />
    </>
  );
}

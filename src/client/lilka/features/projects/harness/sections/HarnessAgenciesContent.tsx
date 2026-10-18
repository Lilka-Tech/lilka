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
                onClick={() =>
                  window.confirm(uiText('harness.implementation.unlink', { name: agency.name })) &&
                  mutateProjectRelation(
                    unlinkAgency,
                    { projectId, agencyId: agency.id },
                    uiText('projects.agency.unlinked.from.project.df1526'),
                    uiText('projects.failed.to.unlink.agency.d9fe66'),
                  )
                }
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

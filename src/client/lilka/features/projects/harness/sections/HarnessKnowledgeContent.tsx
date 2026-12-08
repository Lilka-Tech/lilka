import { useCallback, useMemo, useState } from 'react';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { Text } from '@/client/lilka/components/ui/text';
import { KnowledgeLabCreateDialog } from '@/client/lilka/features/console/views/KnowledgeLabsView/KnowledgeLabCreateDialog';
import { KnowledgeLabDetail } from '@/client/lilka/features/console/views/KnowledgeLabsView/KnowledgeLabDetail';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import styles from './HarnessKnowledgeContent.module.css';

type LabSummary = {
  id: string;
  name: string;
  description?: string | null;
  projectId: string;
  sourceCount: number;
  artifactCount: number;
  status: string;
};

/**
 * Knowledge labs inside Harness › Recursos — unified editorial master-detail split,
 * without WorkspaceShell / duplicate ContentShell headers.
 */
export function HarnessKnowledgeContent() {
  const { projectId } = useActiveProject();
  const [selectedLabId, setSelectedLabId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [search, setSearch] = useState('');

  const labsQuery = trpc.knowledgeLabsRouter.queryLabs.useQuery({ projectId: projectId as never }, { enabled: Boolean(projectId) });
  const createMutation = trpc.knowledgeLabsRouter.createLab.useMutation({
    onSuccess: (lab) => {
      void labsQuery.refetch();
      setSelectedLabId(lab.id);
      setShowCreate(false);
    },
  });

  const labs = useMemo(() => (labsQuery.data ?? []) as LabSummary[], [labsQuery.data]);
  const filteredLabs = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return labs;
    return labs.filter((lab) => lab.name.toLowerCase().includes(term));
  }, [labs, search]);

  const selectedLab = useMemo(() => labs.find((lab) => lab.id === selectedLabId) ?? null, [labs, selectedLabId]);

  const openCreate = useCallback(() => {
    createMutation.reset();
    setShowCreate(true);
  }, [createMutation]);

  const handleCreate = useCallback(
    async (name: string, description: string) => {
      if (!projectId) return;
      await createMutation.mutateAsync({ name, description: description || null, projectId: projectId as never });
    },
    [createMutation, projectId],
  );

  if (!projectId) {
    return (
      <EmptyState
        icon="Sparkles"
        title={uiText('console.no.knowledge.labs.ed5c9f')}
        description={uiText('console.no.projects.available.16a002')}
        density="panel"
      />
    );
  }

  return (
    <>
      <div className={editorialStyles.masterDetail}>
        <div className={`${editorialStyles.pane} ${styles.paneHeight}`}>
          <ResourceExplorer
            variant="editorial"
            title={uiText('components.knowledge.labs.title.7f3a21')}
            icon="Sparkles"
            count={filteredLabs.length}
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder={uiText('console.search.knowledge.labs.449b78')}
            onCreateClick={openCreate}
            createLabel={uiText('console.new.knowledge.lab.8e3c63')}
          >
            {labsQuery.isLoading ? (
              <EmptyState
                icon="Refresh"
                title={uiText('components.loading.9e0a40')}
                description={uiText('components.searching.knowledge.labs.345f16')}
                density="fill"
              />
            ) : null}
            {labsQuery.isError ? (
              <EmptyState
                icon="X"
                title={uiText('connectors.error.8dba36')}
                description={uiText('console.failed.to.load.knowledge.labs.fa8dda')}
                density="fill"
                tone="error"
                actions={[{ label: uiText('components.try.again.04fc24'), variant: 'secondary', onClick: () => void labsQuery.refetch() }]}
              />
            ) : null}
            {!labsQuery.isLoading && !labsQuery.isError
              ? filteredLabs.map((lab) => (
                  <ResourceListItem
                    key={lab.id}
                    id={lab.id}
                    name={lab.name}
                    description={uiText('console.sources.artifacts.3c2933', { value0: lab.sourceCount, value1: lab.artifactCount })}
                    isActive={lab.id === selectedLabId}
                    onSelect={setSelectedLabId}
                    badges={[lab.status === 'active' ? uiText('components.active.8263fd') : uiText('components.archived.8d036b')]}
                  />
                ))
              : null}
            {!labsQuery.isLoading && !labsQuery.isError && filteredLabs.length === 0 ? (
              <EmptyState
                icon="Sparkles"
                title={search ? uiText('code.no.results.44deb7') : uiText('console.no.knowledge.labs.ed5c9f')}
                description={search ? uiText('components.adjust.your.search.70fbbd') : uiText('console.create.a.knowledge.lab.to.get.started.b3bc52')}
                density="fill"
              />
            ) : null}
          </ResourceExplorer>
        </div>

        <section className={`${editorialStyles.pane} ${styles.paneHeight}`} aria-label={uiText('components.knowledge.lab.detail.aria.8a4b32')}>
          {selectedLab ? (
            <div className={`${editorialStyles.paneBody} ${styles.paneBodyPadded}`}>
              <div className={styles.detailHeader}>
                <Text as="h2" size={15} weight={700} tone="default" className={styles.title}>
                  {selectedLab.name}
                </Text>
                {selectedLab.description ? (
                  <Text as="p" size={12} tone="muted" leading={1.45} className={styles.description}>
                    {selectedLab.description}
                  </Text>
                ) : (
                  <Text as="p" size={12} tone="muted" leading={1.45} className={styles.description}>
                    {uiText('components.manage.this.knowledge.lab.s.sources.notes.and.artifacts.1457ef')}
                  </Text>
                )}
              </div>
              <KnowledgeLabDetail
                key={selectedLab.id}
                labId={selectedLab.id}
                projectId={selectedLab.projectId}
                onDelete={() => {
                  setSelectedLabId(null);
                  void labsQuery.refetch();
                }}
                onUpdated={() => void labsQuery.refetch()}
              />
            </div>
          ) : (
            <EmptyState
              icon="Sparkles"
              title={uiText('console.no.knowledge.lab.selected.42bd77')}
              description={uiText('console.select.an.item.in.the.sidebar.or.create.a.f13da1')}
              density="fill"
              actions={[{ label: uiText('console.new.knowledge.lab.8e3c63'), variant: 'primary', onClick: openCreate }]}
            />
          )}
        </section>
      </div>

      {showCreate ? (
        <KnowledgeLabCreateDialog
          onClose={() => setShowCreate(false)}
          onCreate={handleCreate}
          isPending={createMutation.isPending}
          error={createMutation.error?.message ?? null}
        />
      ) : null}
    </>
  );
}

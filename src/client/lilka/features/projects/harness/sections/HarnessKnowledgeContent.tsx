import { useCallback, useMemo, useState } from 'react';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { KnowledgeLabCreateDialog } from '@/client/lilka/features/console/views/KnowledgeLabsView/KnowledgeLabCreateDialog';
import { KnowledgeLabDetail } from '@/client/lilka/features/console/views/KnowledgeLabsView/KnowledgeLabDetail';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { harnessSectionBodyStyle } from '../../harnessUiShared';

type LabSummary = {
  id: string;
  name: string;
  description?: string | null;
  projectId: string;
  sourceCount: number;
  artifactCount: number;
  status: string;
};

const splitStyle = {
  display: 'grid',
  gridTemplateColumns: 'minmax(220px, 0.75fr) minmax(420px, 1.7fr)',
  gap: 12,
  minHeight: 0,
} as const;

const listPaneStyle = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  overflow: 'hidden',
  minHeight: 480,
  maxHeight: 'min(70vh, 640px)',
  display: 'flex',
  flexDirection: 'column',
} as const;

const detailPaneOuterStyle = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  minHeight: 480,
  maxHeight: 'min(70vh, 640px)',
  overflow: 'hidden',
  minWidth: 0,
} as const;

const detailPaneStyle = {
  ...harnessSectionBodyStyle,
  minHeight: 0,
  overflow: 'auto',
};

/**
 * Knowledge labs inside Harness › Recursos — same split-list pattern as Skills,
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
      <div style={splitStyle}>
        <div style={listPaneStyle}>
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
                density="panel"
              />
            ) : null}
            {labsQuery.isError ? (
              <EmptyState
                icon="X"
                title={uiText('connectors.error.8dba36')}
                description={uiText('console.failed.to.load.knowledge.labs.fa8dda')}
                density="panel"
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
                density="panel"
              />
            ) : null}
          </ResourceExplorer>
        </div>

        <section style={{ ...detailPaneOuterStyle, ...detailPaneStyle }} aria-label={uiText('components.knowledge.lab.detail.aria.8a4b32')}>
          {selectedLab ? (
            <>
              <div style={{ marginBottom: 12 }}>
                <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--lk-fg)' }}>{selectedLab.name}</h2>
                {selectedLab.description ? (
                  <p style={{ margin: '6px 0 0', fontSize: 12, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>{selectedLab.description}</p>
                ) : (
                  <p style={{ margin: '6px 0 0', fontSize: 12, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>
                    {uiText('components.manage.this.knowledge.lab.s.sources.notes.and.artifacts.1457ef')}
                  </p>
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
            </>
          ) : (
            <EmptyState
              icon="Sparkles"
              title={uiText('console.no.knowledge.lab.selected.42bd77')}
              description={uiText('console.select.an.item.in.the.sidebar.or.create.a.f13da1')}
              density="panel"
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

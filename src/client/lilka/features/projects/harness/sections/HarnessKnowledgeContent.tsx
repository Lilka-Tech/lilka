import { useCallback, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EditorialListItem, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Text } from '@/client/lilka/components/ui/text';
import { KnowledgeLabCreateDialog } from '@/client/lilka/features/console/views/KnowledgeLabsView/KnowledgeLabCreateDialog';
import { KnowledgeLabDetail } from '@/client/lilka/features/console/views/KnowledgeLabsView/KnowledgeLabDetail';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { HarnessMasterDetail } from '../components/HarnessMasterDetail';
import styles from './HarnessKnowledgeContent.module.css';
import { KnowledgeEmbeddingsConfigPanel } from './KnowledgeEmbeddingsConfigPanel';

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
 * Knowledge labs inside Harness › Resources — unified full-height master-detail split.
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
        density="fill"
      />
    );
  }

  const listContent = labsQuery.isLoading ? (
    <div style={{ padding: 10 }}>
      <InlineStatus icon="Refresh" compact>
        {uiText('components.searching.knowledge.labs.345f16')}
      </InlineStatus>
    </div>
  ) : labsQuery.isError ? (
    <EmptyState
      icon="X"
      title={uiText('connectors.error.8dba36')}
      description={uiText('console.failed.to.load.knowledge.labs.fa8dda')}
      density="fill"
      tone="error"
      actions={[{ label: uiText('components.try.again.04fc24'), variant: 'secondary', onClick: () => void labsQuery.refetch() }]}
    />
  ) : filteredLabs.length === 0 ? (
    <EmptyState
      icon="Sparkles"
      title={search ? uiText('code.no.results.44deb7') : uiText('console.no.knowledge.labs.ed5c9f')}
      description={search ? uiText('components.adjust.your.search.70fbbd') : uiText('console.create.a.knowledge.lab.to.get.started.b3bc52')}
      density="fill"
    />
  ) : (
    <>
      {filteredLabs.map((lab) => (
        <EditorialListItem
          key={lab.id}
          active={lab.id === selectedLabId}
          title={lab.name}
          meta={uiText('console.sources.artifacts.3c2933', { value0: lab.sourceCount, value1: lab.artifactCount })}
          right={
            <Chip tone={lab.status === 'active' ? 'ok' : 'default'}>
              {lab.status === 'active' ? uiText('components.active.8263fd') : uiText('components.archived.8d036b')}
            </Chip>
          }
          onClick={() => setSelectedLabId(lab.id)}
        />
      ))}
    </>
  );

  const detailContent = selectedLab ? (
    <div className={editorialStyles.flushDetailScroll}>
      <div className={styles.detailHeader}>
        <Text as="h2" size={15} weight={700} tone="default" className={styles.title}>
          {selectedLab.name}
        </Text>
        <Text as="p" size={12} tone="muted" leading={1.45} className={styles.description}>
          {selectedLab.description || uiText('components.manage.this.knowledge.lab.s.sources.notes.and.artifacts.1457ef')}
        </Text>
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
  );

  return (
    <div className={selectedLab ? editorialStyles.focusedWrapper : editorialStyles.stack}>
      {!selectedLab ? <KnowledgeEmbeddingsConfigPanel /> : null}
      <HarnessMasterDetail
        listTitle={uiText('components.knowledge.labs.title.7f3a21')}
        count={filteredLabs.length}
        headerActions={
          <Button size="sm" variant="primary" onClick={openCreate}>
            <Icon name="Plus" size="sm" /> {uiText('ui.new.b73f28')}
          </Button>
        }
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={uiText('console.search.knowledge.labs.449b78')}
        searchAriaLabel={uiText('console.search.knowledge.labs.449b78')}
        listAriaLabel={uiText('components.knowledge.labs.title.7f3a21')}
        detailAriaLabel={uiText('components.knowledge.lab.detail.aria.8a4b32')}
        listContent={listContent}
        detailContent={detailContent}
        hasSelection={Boolean(selectedLab)}
        selectedId={selectedLabId}
        onClearSelection={() => setSelectedLabId(null)}
        switcherOptions={filteredLabs.map((lab) => ({ id: lab.id, label: lab.name }))}
        onSwitchSelection={(id) => setSelectedLabId(id)}
      />

      {showCreate ? (
        <KnowledgeLabCreateDialog
          onClose={() => setShowCreate(false)}
          onCreate={handleCreate}
          isPending={createMutation.isPending}
          error={createMutation.error?.message ?? null}
        />
      ) : null}
    </div>
  );
}

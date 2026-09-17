import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { KnowledgeLabCreateDialog } from './KnowledgeLabCreateDialog';
import { KnowledgeLabDetail } from './KnowledgeLabDetail';
import styles from './KnowledgeLayout.module.css';

type LabSummary = {
  id: string;
  name: string;
  description?: string | null;
  projectId: string;
  sourceCount: number;
  artifactCount: number;
  status: string;
};

export function KnowledgeLayout({ projectId: lockedProjectId, readOnly = false }: { projectId?: string; readOnly?: boolean } = {}) {
  const navigate = useNavigate();
  const [selectedLabId, setSelectedLabId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const projects = projectsQuery.data ?? [];
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const projectId = lockedProjectId ?? selectedProjectId ?? projects[0]?.id ?? null;

  const labsQuery = trpc.knowledgeLabsRouter.queryLabs.useQuery({ projectId: projectId as never }, { enabled: Boolean(projectId) });
  const createMutation = trpc.knowledgeLabsRouter.createLab.useMutation({
    onSuccess: (lab) => {
      void labsQuery.refetch();
      setSelectedLabId(lab.id);
      setShowCreate(false);
    },
  });

  const labs = useMemo(() => (labsQuery.data ?? []) as LabSummary[], [labsQuery.data]);
  const selectedLab = useMemo(() => labs.find((lab) => lab.id === selectedLabId) ?? null, [labs, selectedLabId]);

  const handleCreate = useCallback(
    async (name: string, description: string) => {
      if (!projectId) return;
      await createMutation.mutateAsync({ name, description: description || null, projectId: projectId as never });
    },
    [createMutation, projectId],
  );

  const openCreate = useCallback(() => {
    createMutation.reset();
    setShowCreate(true);
  }, [createMutation]);

  const openInProject = useCallback((lab: LabSummary) => navigate(`/projects/${lab.projectId}/harness/resources/knowledge`), [navigate]);

  // Console surface: a common catalog-grid listing (matching ACP/Skills), with
  // each lab offering an "Open in project" action.
  if (readOnly) {
    const gridItems: ConsoleCatalogGridItem[] = labs.map((lab) => ({
      id: lab.id,
      name: lab.name,
      description: lab.description ?? undefined,
      meta: uiText('console.sources.artifacts.3c2933', { value0: lab.sourceCount, value1: lab.artifactCount }),
      icon: 'Sparkles',
      searchableText: `${lab.name} ${lab.description ?? ''}`,
      badges: (
        <Chip tone={lab.status === 'active' ? 'ok' : 'default'}>
          {lab.status === 'active' ? uiText('components.active.8263fd') : uiText('components.archived.8d036b')}
        </Chip>
      ),
      footer: (
        <Button variant="primary" size="sm" onClick={() => openInProject(lab)}>
          {uiText('console.open.in.project.c56e97')}
        </Button>
      ),
    }));

    return (
      <WorkspaceShell>
        <ContentShell
          breadcrumbs={['Console', 'Knowledge']}
          title="Knowledge"
          description={uiText('console.manage.your.knowledge.labs.e57fea')}
          icon="Sparkles"
        >
          <ConsoleCatalogGrid
            items={gridItems}
            isLoading={labsQuery.isLoading}
            errorMessage={labsQuery.isError ? uiText('console.failed.to.load.knowledge.labs.fa8dda') : null}
            emptyTitle={uiText('console.no.knowledge.labs.ed5c9f')}
            emptyDescription={uiText('console.select.a.knowledge.lab.to.inspect.it.and.open.9bdb40')}
            searchPlaceholder={uiText('console.search.knowledge.labs.449b78')}
            ariaLabel="Knowledge Labs"
            toolbar={
              !lockedProjectId ? (
                <select
                  className="lk-select lk-control-compact"
                  aria-label={uiText('console.knowledge.lab.project.203790')}
                  value={projectId ?? ''}
                  onChange={(event) => {
                    setSelectedProjectId(event.target.value);
                    setSelectedLabId(null);
                  }}
                >
                  {!projects.length ? <option value="">{uiText('console.no.projects.available.16a002')}</option> : null}
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
              ) : undefined
            }
          />
        </ContentShell>
      </WorkspaceShell>
    );
  }

  // Editable surface (Harness): keep the explorer + detail + create flow.
  return (
    <div className={styles.root}>
      <WorkspaceShell>
        <div className={styles.compactPicker}>
          {!lockedProjectId ? (
            <select
              className="lk-select lk-control-compact"
              aria-label={uiText('console.knowledge.lab.project.203790')}
              value={projectId ?? ''}
              onChange={(event) => {
                setSelectedProjectId(event.target.value);
                setSelectedLabId(null);
              }}
            >
              {!projects.length ? <option value="">{uiText('console.no.projects.available.16a002')}</option> : null}
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          ) : null}
          <select
            className="lk-select lk-control-compact"
            aria-label={uiText('console.select.knowledge.lab.bddefb')}
            value={selectedLab?.id ?? ''}
            disabled={labsQuery.isLoading || labsQuery.isError}
            onChange={(event) => {
              setSelectedLabId(event.target.value || null);
              setShowCreate(false);
            }}
          >
            <option value="">
              {labsQuery.isLoading
                ? uiText('console.loading.knowledge.labs.d871b3')
                : labs.length
                  ? uiText('console.select.knowledge.lab.bddefb')
                  : uiText('console.no.knowledge.labs.ed5c9f')}
            </option>
            {labs.map((lab) => (
              <option key={lab.id} value={lab.id}>
                {lab.name}
              </option>
            ))}
          </select>
          {projectId ? (
            <Button size="sm" onClick={openCreate}>
              {uiText('console.new.knowledge.lab.8e3c63')}
            </Button>
          ) : null}
          {labsQuery.isError ? (
            <div role="alert">
              {uiText('console.could.not.load.knowledge.labs.11917f')}{' '}
              <Button size="sm" onClick={() => void labsQuery.refetch()}>
                {uiText('components.try.again.04fc24')}
              </Button>
            </div>
          ) : null}
        </div>
        <KnowledgeExplorer
          labs={labs}
          selectedLabId={selectedLabId}
          isLoading={labsQuery.isLoading}
          isError={labsQuery.isError}
          onSelect={(id) => {
            setSelectedLabId(id);
            setShowCreate(false);
          }}
          onCreate={!projectId ? undefined : openCreate}
          projects={projects}
          selectedProjectId={projectId}
          lockedProject={Boolean(lockedProjectId)}
          onProjectChange={(id) => {
            setSelectedProjectId(id);
            setSelectedLabId(null);
          }}
        />

        {selectedLab ? (
          <ContentShell
            hideHeader={Boolean(lockedProjectId)}
            breadcrumbs={[lockedProjectId ? 'Harness' : 'Console', 'Knowledge', selectedLab.name]}
            title={selectedLab.name}
            description={selectedLab.description ?? uiText('components.manage.this.knowledge.lab.s.sources.notes.and.artifacts.1457ef')}
            icon="Sparkles"
            constrainWidth={false}
          >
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
          </ContentShell>
        ) : (
          <ContentShell
            hideHeader={Boolean(lockedProjectId)}
            breadcrumbs={[lockedProjectId ? 'Harness' : 'Console', 'Knowledge']}
            title="Knowledge"
            description={uiText('console.manage.your.knowledge.labs.e57fea')}
            icon="Sparkles"
          >
            <EmptyState
              icon="Sparkles"
              title={uiText('console.no.knowledge.lab.selected.42bd77')}
              description={uiText('console.select.an.item.in.the.sidebar.or.create.a.f13da1')}
              density="fill"
              actions={!projectId ? undefined : [{ label: uiText('console.new.knowledge.lab.8e3c63'), variant: 'primary', onClick: openCreate }]}
            />
          </ContentShell>
        )}

        {showCreate ? (
          <KnowledgeLabCreateDialog
            onClose={() => setShowCreate(false)}
            onCreate={handleCreate}
            isPending={createMutation.isPending}
            error={createMutation.error?.message ?? null}
          />
        ) : null}
      </WorkspaceShell>
    </div>
  );
}

interface KnowledgeExplorerProps {
  labs: LabSummary[];
  selectedLabId: string | null;
  isLoading: boolean;
  isError: boolean;
  onSelect: (id: string) => void;
  onCreate?: () => void;
  projects: Array<{ id: string; name: string }>;
  selectedProjectId: string | null;
  lockedProject: boolean;
  onProjectChange: (id: string) => void;
}

function KnowledgeExplorer({
  labs,
  selectedLabId,
  isLoading,
  isError,
  onSelect,
  onCreate,
  projects,
  selectedProjectId,
  lockedProject,
  onProjectChange,
}: KnowledgeExplorerProps) {
  const [search, setSearch] = useState('');
  const filteredLabs = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return labs;
    return labs.filter((lab) => lab.name.toLowerCase().includes(term));
  }, [labs, search]);

  return (
    <ResourceExplorer
      title="Knowledge Labs"
      icon="Sparkles"
      count={filteredLabs.length}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder={uiText('console.search.knowledge.labs.449b78')}
      onCreateClick={onCreate}
      createLabel={uiText('console.new.knowledge.lab.8e3c63')}
    >
      {!lockedProject ? (
        <select
          className="lk-select lk-control-compact"
          aria-label={uiText('console.knowledge.lab.project.203790')}
          value={selectedProjectId ?? ''}
          onChange={(event) => onProjectChange(event.target.value)}
          style={{
            width: '100%',
            marginBottom: 8,
            padding: 8,
            borderRadius: 6,
            border: '1px solid var(--lk-border)',
            background: 'var(--lk-bg)',
            color: 'var(--lk-fg)',
          }}
        >
          {projects.length === 0 ? <option value="">{uiText('console.no.projects.available.16a002')}</option> : null}
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      ) : null}
      {isLoading ? (
        <EmptyState
          icon="Refresh"
          title={uiText('components.loading.9e0a40')}
          description={uiText('components.searching.knowledge.labs.345f16')}
          density="panel"
        />
      ) : null}
      {isError ? (
        <EmptyState
          icon="X"
          title={uiText('connectors.error.8dba36')}
          description={uiText('console.failed.to.load.knowledge.labs.fa8dda')}
          density="panel"
          tone="error"
        />
      ) : null}
      {!isLoading && !isError
        ? filteredLabs.map((lab) => (
            <ResourceListItem
              key={lab.id}
              id={lab.id}
              name={lab.name}
              description={uiText('console.sources.artifacts.3c2933', { value0: lab.sourceCount, value1: lab.artifactCount })}
              isActive={lab.id === selectedLabId}
              onSelect={onSelect}
              badges={[lab.status === 'active' ? uiText('components.active.8263fd') : uiText('components.archived.8d036b')]}
            />
          ))
        : null}
      {!isLoading && !isError && filteredLabs.length === 0 ? (
        <EmptyState
          icon="Sparkles"
          title={search ? uiText('code.no.results.44deb7') : uiText('console.no.knowledge.labs.ed5c9f')}
          description={search ? uiText('components.adjust.your.search.70fbbd') : uiText('console.create.a.knowledge.lab.to.get.started.b3bc52')}
          density="panel"
        />
      ) : null}
    </ResourceExplorer>
  );
}

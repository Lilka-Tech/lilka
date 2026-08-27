import { useCallback, useMemo, useState } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { trpc } from '@/client/lilka/service';
import { KnowledgeLabCreateDialog } from './KnowledgeLabCreateDialog';
import { KnowledgeLabDetail } from './KnowledgeLabDetail';

export function KnowledgeLayout() {
  const [selectedLabId, setSelectedLabId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const projects = projectsQuery.data ?? [];
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const projectId = selectedProjectId ?? projects[0]?.id ?? null;

  const labsQuery = trpc.knowledgeLabsRouter.queryLabs.useQuery({ projectId: projectId as never }, { enabled: Boolean(projectId) });
  const createMutation = trpc.knowledgeLabsRouter.createLab.useMutation({
    onSuccess: (lab) => {
      void labsQuery.refetch();
      setSelectedLabId(lab.id);
      setShowCreate(false);
    },
  });

  const labs = useMemo(() => labsQuery.data ?? [], [labsQuery.data]);
  const selectedLab = useMemo(() => labs.find((lab) => lab.id === selectedLabId) ?? null, [labs, selectedLabId]);

  const handleCreate = useCallback(
    (name: string, description: string) => {
      if (!projectId) return;
      createMutation.mutate({ name, description: description || null, projectId: projectId as never });
    },
    [createMutation, projectId],
  );

  return (
    <WorkspaceShell>
      <KnowledgeExplorer
        labs={labs}
        selectedLabId={selectedLabId}
        isLoading={labsQuery.isLoading}
        isError={labsQuery.isError}
        onSelect={(id) => {
          setSelectedLabId(id);
          setShowCreate(false);
        }}
        onCreate={() => setShowCreate(true)}
        projects={projects}
        selectedProjectId={projectId}
        onProjectChange={(id) => {
          setSelectedProjectId(id);
          setSelectedLabId(null);
        }}
      />

      {selectedLab ? (
        <ContentShell
          breadcrumbs={['Console', 'Knowledge', selectedLab.name]}
          title={selectedLab.name}
          description={selectedLab.description ?? 'Gerencie as fontes, notas e artefatos deste Knowledge Lab.'}
          icon="Sparkles"
          constrainWidth={false}
        >
          <KnowledgeLabDetail
            labId={selectedLab.id}
            projectId={selectedLab.projectId}
            onDelete={() => {
              setSelectedLabId(null);
              void labsQuery.refetch();
            }}
          />
        </ContentShell>
      ) : (
        <ContentShell breadcrumbs={['Console', 'Knowledge']} title="Knowledge" description="Gerencie seus laboratórios de conhecimento." icon="Sparkles">
          <EmptyState
            icon="Sparkles"
            title="Nenhum Knowledge Lab selecionado"
            description="Selecione um item na lista lateral ou crie um novo Knowledge Lab para começar."
            density="fill"
            actions={[{ label: 'Novo Knowledge Lab', variant: 'primary', onClick: () => setShowCreate(true) }]}
          />
        </ContentShell>
      )}

      {showCreate ? <KnowledgeLabCreateDialog onClose={() => setShowCreate(false)} onCreate={handleCreate} /> : null}
    </WorkspaceShell>
  );
}

interface KnowledgeExplorerProps {
  labs: Array<{ id: string; name: string; sourceCount: number; artifactCount: number; status: string }>;
  selectedLabId: string | null;
  isLoading: boolean;
  isError: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
  projects: Array<{ id: string; name: string }>;
  selectedProjectId: string | null;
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
      searchPlaceholder="Buscar Knowledge Lab..."
      onCreateClick={onCreate}
      createLabel="Novo Knowledge Lab"
    >
      <select
        aria-label="Projeto do Knowledge Lab"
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
        {projects.length === 0 ? <option value="">Nenhum projeto disponível</option> : null}
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
      {isLoading ? <EmptyState icon="Refresh" title="Carregando..." description="Buscando Knowledge Labs..." density="panel" /> : null}
      {isError ? <EmptyState icon="X" title="Erro" description="Falha ao carregar Knowledge Labs." density="panel" tone="error" /> : null}
      {!isLoading && !isError
        ? filteredLabs.map((lab) => (
            <ResourceListItem
              key={lab.id}
              id={lab.id}
              name={lab.name}
              description={`${lab.sourceCount} fontes · ${lab.artifactCount} artefatos`}
              isActive={lab.id === selectedLabId}
              onSelect={onSelect}
              badges={[lab.status === 'active' ? 'Ativo' : 'Arquivado']}
            />
          ))
        : null}
      {!isLoading && !isError && filteredLabs.length === 0 ? (
        <EmptyState
          icon="Sparkles"
          title={search ? 'Nenhum resultado' : 'Nenhum Knowledge Lab'}
          description={search ? 'Ajuste a busca.' : 'Crie um Knowledge Lab para começar.'}
          density="panel"
        />
      ) : null}
    </ResourceExplorer>
  );
}

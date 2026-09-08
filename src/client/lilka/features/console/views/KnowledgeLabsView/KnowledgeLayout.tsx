import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { trpc } from '@/client/lilka/service';
import { KnowledgeLabCreateDialog } from './KnowledgeLabCreateDialog';
import { KnowledgeLabDetail } from './KnowledgeLabDetail';
import styles from './KnowledgeLayout.module.css';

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

  const labs = useMemo(() => labsQuery.data ?? [], [labsQuery.data]);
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

  return (
    <div className={styles.root}>
      <WorkspaceShell>
        <div className={styles.compactPicker}>
          {!lockedProjectId ? (
            <select
              aria-label="Projeto do Knowledge Lab"
              value={projectId ?? ''}
              onChange={(event) => {
                setSelectedProjectId(event.target.value);
                setSelectedLabId(null);
              }}
            >
              {!projects.length ? <option value="">Nenhum projeto disponível</option> : null}
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          ) : null}
          <select
            aria-label="Selecionar Knowledge Lab"
            value={selectedLab?.id ?? ''}
            disabled={labsQuery.isLoading || labsQuery.isError}
            onChange={(event) => {
              setSelectedLabId(event.target.value || null);
              setShowCreate(false);
            }}
          >
            <option value="">{labsQuery.isLoading ? 'Carregando Knowledge Labs…' : labs.length ? 'Selecionar Knowledge Lab' : 'Nenhum Knowledge Lab'}</option>
            {labs.map((lab) => (
              <option key={lab.id} value={lab.id}>
                {lab.name}
              </option>
            ))}
          </select>
          {!readOnly && projectId ? (
            <Button size="sm" onClick={openCreate}>
              Novo Knowledge Lab
            </Button>
          ) : null}
          {labsQuery.isError ? (
            <div role="alert">
              Não foi possível carregar os Knowledge Labs.{' '}
              <Button size="sm" onClick={() => void labsQuery.refetch()}>
                Tentar novamente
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
          onCreate={readOnly || !projectId ? undefined : openCreate}
          projects={projects}
          selectedProjectId={projectId}
          lockedProject={Boolean(lockedProjectId)}
          onProjectChange={(id) => {
            setSelectedProjectId(id);
            setSelectedLabId(null);
          }}
        />

        {selectedLab && readOnly ? (
          <ContentShell
            hideHeader={Boolean(lockedProjectId)}
            breadcrumbs={[lockedProjectId ? 'Harness' : 'Console', 'Knowledge', selectedLab.name]}
            title={selectedLab.name}
            description="Catálogo somente leitura. Fontes e artefatos são editados no Harness do projeto."
            icon="Sparkles"
          >
            <div style={{ display: 'grid', gap: 12 }}>
              <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>
                {selectedLab.sourceCount} fontes · {selectedLab.artifactCount} artefatos
              </div>
              <div>
                <Button variant="primary" onClick={() => navigate(`/projects/${selectedLab.projectId}/harness/resources/knowledge`)}>
                  Abrir no projeto
                </Button>
              </div>
            </div>
          </ContentShell>
        ) : selectedLab ? (
          <ContentShell
            hideHeader={Boolean(lockedProjectId)}
            breadcrumbs={[lockedProjectId ? 'Harness' : 'Console', 'Knowledge', selectedLab.name]}
            title={selectedLab.name}
            description={selectedLab.description ?? 'Gerencie as fontes, notas e artefatos deste Knowledge Lab.'}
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
            description="Gerencie seus laboratórios de conhecimento."
            icon="Sparkles"
          >
            <EmptyState
              icon="Sparkles"
              title="Nenhum Knowledge Lab selecionado"
              description={
                readOnly
                  ? 'Selecione um Knowledge Lab na lista para consultar e abrir no projeto proprietário.'
                  : 'Selecione um item na lista lateral ou crie um novo Knowledge Lab para começar.'
              }
              density="fill"
              actions={readOnly || !projectId ? undefined : [{ label: 'Novo Knowledge Lab', variant: 'primary', onClick: openCreate }]}
            />
          </ContentShell>
        )}

        {showCreate && !readOnly ? (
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
  labs: Array<{ id: string; name: string; sourceCount: number; artifactCount: number; status: string }>;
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
      searchPlaceholder="Buscar Knowledge Lab..."
      onCreateClick={onCreate}
      createLabel="Novo Knowledge Lab"
    >
      {!lockedProject ? (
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
      ) : null}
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

import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { apiTrpc, trpc } from '@/client/lilka/service';
import type { ProjectListItemResponse } from '@/server/lilka/projects/inbound/dtos/project.dto';
import { NewProjectDialog } from './components/NewProjectDialog';
import { projectWorkspacePath, writeLastActiveProjectId } from './projectWorkspaceStorage';
import { projectSyncOrchestrator } from './sync/ProjectSyncOrchestrator';

type FilterId = 'all' | 'owned' | 'member';

const FILTERS: ContextNavItem[] = [
  { id: 'all', label: 'Todos', icon: 'Grid' },
  { id: 'owned', label: 'Meus projetos', icon: 'User' },
  { id: 'member', label: 'Participo', icon: 'Share' },
];

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))',
  gap: 10,
  listStyle: 'none',
  margin: 0,
  padding: 0,
};

const itemStyle: CSSProperties = {
  width: '100%',
  minHeight: 136,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 14,
  padding: 14,
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  textAlign: 'left',
  transition: 'border-color 150ms ease-out, background 150ms ease-out, transform 150ms ease-out',
};

function relativeTime(dateString: string): string {
  const diff = Date.now() - new Date(dateString).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'agora';
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h`;
  return `${Math.floor(hours / 24)} d`;
}

function isMyProject(project: ProjectListItemResponse, currentUserId: string | null): boolean {
  // A project that exists only in this Lilka workspace belongs to this user.
  if (!project.remoteId) return true;
  // Remote project metadata is authoritative once it is available. Until the
  // profile request resolves, leave it visible under "Meus projetos" rather
  // than incorrectly treating an owned project as participation-only.
  return !currentUserId || project.ownerId === currentUserId;
}

export function ProjectsListLayout() {
  const navigate = useNavigate();
  const { toast, showSuccess, showError, hideToast } = useToast();
  const { isAuthenticated, isLoading: authLoading, isAuthEnabled } = useAuth();
  const utils = trpc.useUtils();
  const importStartedRef = useRef(false);
  const { projects, isLoading, isError, error, refetch, create } = useProjects();
  const profileQuery = apiTrpc.userRouter.getMyProfile.useQuery(undefined, {
    enabled: isAuthenticated && isAuthEnabled,
    staleTime: 60_000,
  });

  const [activeFilter, setActiveFilter] = useState<FilterId>('all');
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const currentUserId = profileQuery.data?.id ?? null;

  useEffect(() => {
    if (authLoading || !isAuthenticated || !isAuthEnabled || importStartedRef.current) return;
    importStartedRef.current = true;
    void projectSyncOrchestrator
      .importRemoteProjects()
      .then(() => utils.projectRouter.queryProjects.invalidate())
      .catch(() => {
        importStartedRef.current = false;
      });
  }, [authLoading, isAuthenticated, isAuthEnabled, utils.projectRouter]);

  const sortedProjects = useMemo(() => [...projects].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()), [projects]);

  const filteredProjects = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return sortedProjects.filter((project) => {
      const owned = isMyProject(project, currentUserId);
      if (activeFilter === 'owned' && !owned) return false;
      if (activeFilter === 'member' && owned) return false;
      if (!normalized) return true;
      return [project.name, project.description, project.localFolderPath].filter(Boolean).join(' ').toLowerCase().includes(normalized);
    });
  }, [activeFilter, currentUserId, query, sortedProjects]);

  const counts = useMemo(
    () => ({
      all: projects.length,
      owned: projects.filter((project) => isMyProject(project, currentUserId)).length,
      member: projects.filter((project) => !isMyProject(project, currentUserId)).length,
    }),
    [currentUserId, projects],
  );

  const openProject = useCallback(
    (projectId: string) => {
      writeLastActiveProjectId(projectId);
      navigate(projectWorkspacePath(projectId, 'work'));
    },
    [navigate],
  );

  const handleNewProject = useCallback(
    (values: ProjectFormValues) => {
      create.mutate(values, {
        onSuccess: (created) => {
          const discovery = created.harnessDiscovery;
          showSuccess(
            discovery?.status === 'pending_review'
              ? `Projeto criado. Harness detectado em ${discovery.harnessPath}; revise a importação na área Harness.`
              : discovery?.status === 'invalid'
                ? 'Projeto criado. O .lilka encontrado é inválido e não foi importado.'
                : 'Projeto criado',
          );
          setCreateOpen(false);
          if (discovery?.status === 'pending_review' || discovery?.status === 'invalid') {
            writeLastActiveProjectId(created.id);
            navigate(`${projectWorkspacePath(created.id, 'harness')}/settings/general`);
          } else openProject(created.id);
        },
        onError: (err) => showError(err.message ?? 'Erro ao criar projeto'),
      });
    },
    [create, openProject, showError, showSuccess, navigate],
  );

  const filterItems = useMemo<ContextNavItem[]>(() => FILTERS.map((filter) => ({ ...filter, count: counts[filter.id as FilterId] })), [counts]);

  return (
    <WorkspaceShell responsiveCss="@media (max-width: 900px) { [data-context-nav] { width: 80px !important; min-width: 80px !important; } [data-context-nav] [data-count] { display: none; } }">
      <ContextNav items={filterItems} activeId={activeFilter} onSelect={(id) => setActiveFilter(id as FilterId)} ariaLabel="Categorias de projetos" />
      <ContentShell
        breadcrumbs={['Projetos']}
        title="Projetos"
        icon="FolderOpen"
        headerActions={
          <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setCreateOpen(true)}>
            Novo projeto
          </Button>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <label style={{ position: 'relative', width: 'min(360px, 100%)' }}>
            <span className="lk-sr-only">Buscar projetos</span>
            <Icon name="Search" size="sm" style={{ position: 'absolute', top: 8, left: 9, color: 'var(--lk-fg-3)' }} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar projetos..."
              style={{
                width: '100%',
                height: 32,
                boxSizing: 'border-box',
                padding: '0 10px 0 30px',
                border: '1px solid var(--lk-border)',
                borderRadius: 6,
                background: 'var(--lk-bg)',
                color: 'var(--lk-fg)',
                fontFamily: 'var(--lk-ff)',
                fontSize: 12,
              }}
            />
          </label>

          {isLoading ? (
            <InlineStatus icon="Refresh">Carregando projetos...</InlineStatus>
          ) : isError ? (
            <EmptyState
              icon="Flag"
              title="Não foi possível carregar projetos"
              description={error?.message ?? 'Revise a conexão com o serviço local e tente carregar a lista novamente.'}
              density="inline"
              tone="error"
              role="alert"
              actions={[{ label: 'Recarregar projetos', variant: 'primary', onClick: () => void refetch() }]}
            />
          ) : filteredProjects.length === 0 ? (
            <EmptyState
              icon={projects.length === 0 ? 'FolderOpen' : 'Search'}
              title={projects.length === 0 ? 'Crie um projeto' : 'Nenhum resultado'}
              description={projects.length === 0 ? 'Agrupe agentes, agências, arquivos e conversas em um contexto.' : 'Ajuste a busca ou o filtro.'}
              density="inline"
              role="note"
            />
          ) : (
            <ul style={gridStyle} aria-label="Lista de projetos">
              {filteredProjects.map((project) => (
                <li key={project.id}>
                  <button type="button" style={itemStyle} onClick={() => openProject(project.id)}>
                    <span style={{ minWidth: 0, width: '100%' }}>
                      <span
                        style={{
                          display: 'block',
                          fontSize: 14,
                          fontWeight: 650,
                          lineHeight: 1.4,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {project.emoji ? `${project.emoji} ` : ''}
                        {project.name || 'Sem nome'}
                      </span>
                      <span
                        style={{
                          display: 'block',
                          marginTop: 2,
                          color: 'var(--lk-fg-3)',
                          fontSize: 12,
                          lineHeight: 1.4,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {project.description ||
                          project.localFolderPath ||
                          (isMyProject(project, currentUserId) ? 'Seu projeto' : 'Você participa deste projeto')}
                      </span>
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--lk-fg-3)', fontSize: 11, whiteSpace: 'nowrap' }}>
                      Atualizado {relativeTime(project.updatedAt)}
                      <Icon name="ChevR" size="sm" />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {createOpen && <NewProjectDialog onSubmit={handleNewProject} onClose={() => setCreateOpen(false)} />}
        <ToastRenderer toast={toast} hideToast={hideToast} />
      </ContentShell>
    </WorkspaceShell>
  );
}

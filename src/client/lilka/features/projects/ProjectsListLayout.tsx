import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { trpc } from '@/client/lilka/service';
import type { ProjectListItemResponse } from '@/server/lilka/projects/inbound/dtos/project.dto';
import { NewProjectDialog } from './components/NewProjectDialog';
import { projectWorkspacePath, writeLastActiveProjectId } from './projectWorkspaceStorage';
import { projectSyncOrchestrator } from './sync/ProjectSyncOrchestrator';

// --- Filter types ---

type FilterId = 'all' | 'personal' | 'shared';

const FILTER_ITEMS: ContextNavItem[] = [
  { id: 'all', label: 'Todos', icon: 'Grid' },
  { id: 'personal', label: 'Pessoais', icon: 'User' },
  { id: 'shared', label: 'Compartilhados', icon: 'Share' },
];

// --- Utility ---

function relativeTime(dateString: string): string {
  const diff = Date.now() - new Date(dateString).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'agora';
  if (mins < 60) return `${mins}min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

// --- Column 3: Detail styles ---

const detailSectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};

const detailFieldStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
};

const detailLabelStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.3,
};

const detailValueStyle: CSSProperties = {
  fontSize: 13,
  color: 'var(--lk-fg)',
  lineHeight: 1.4,
};

const quickActionsStyle: CSSProperties = {
  display: 'flex',
  gap: 8,
  flexWrap: 'wrap',
  marginTop: 8,
};

const linkedResourcesStyle: CSSProperties = {
  display: 'flex',
  gap: 6,
  flexWrap: 'wrap',
};

const chipStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  padding: '2px 8px',
  borderRadius: 4,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  color: 'var(--lk-fg-3)',
};

// --- Main Component ---

export function ProjectsListLayout() {
  const navigate = useNavigate();
  const { toast, showSuccess, showError, hideToast } = useToast();
  const { isAuthenticated, isLoading: authLoading, isAuthEnabled } = useAuth();
  const utils = trpc.useUtils();
  const importStartedRef = useRef(false);
  const { projects, isLoading, isError, error, refetch, create, remove } = useProjects();

  const [activeFilter, setActiveFilter] = useState<FilterId>('all');
  const [query, setQuery] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // Sort projects by most recently updated
  const sortedProjects = useMemo(() => [...projects].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()), [projects]);

  // Apply filter
  const filteredByCategory = useMemo(() => {
    switch (activeFilter) {
      case 'shared':
        return sortedProjects.filter((p) => p.linkedAgentIds.length > 0 || p.linkedAgencyIds.length > 0);
      case 'personal':
        return sortedProjects.filter((p) => p.linkedAgentIds.length === 0 && p.linkedAgencyIds.length === 0);
      default:
        return sortedProjects;
    }
  }, [activeFilter, sortedProjects]);

  // Apply text search
  const filteredProjects = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return filteredByCategory;
    return filteredByCategory.filter((project) => {
      const haystack = [project.name, project.description, project.localFolderPath].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(normalized);
    });
  }, [query, filteredByCategory]);

  // Selected project detail
  const selectedProject = useMemo(() => (selectedProjectId ? (projects.find((p) => p.id === selectedProjectId) ?? null) : null), [selectedProjectId, projects]);

  // Sync remote projects on auth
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

  const handleNewProject = useCallback(
    (values: ProjectFormValues) => {
      create.mutate(values, {
        onSuccess: (created) => {
          showSuccess('Projeto criado');
          setCreateOpen(false);
          writeLastActiveProjectId(created.id);
          navigate(projectWorkspacePath(created.id, 'chat'));
        },
        onError: (err) => showError(err.message ?? 'Erro ao criar projeto'),
      });
    },
    [create, navigate, showError, showSuccess],
  );

  const handleOpenProject = useCallback(
    (projectId: string) => {
      writeLastActiveProjectId(projectId);
      navigate(projectWorkspacePath(projectId, 'chat'));
    },
    [navigate],
  );

  const handleDeleteProject = useCallback(
    (projectId: string) => {
      remove.mutate(
        { id: projectId },
        {
          onSuccess: () => {
            showSuccess('Projeto removido');
            if (selectedProjectId === projectId) setSelectedProjectId(null);
          },
          onError: (err) => showError(err.message ?? 'Erro ao remover projeto'),
        },
      );
    },
    [remove, showSuccess, showError, selectedProjectId],
  );

  // Compute filter counts
  const filterItemsWithCounts = useMemo<ContextNavItem[]>(() => {
    return FILTER_ITEMS.map((item) => {
      let count: number | undefined;
      switch (item.id) {
        case 'all':
          count = projects.length;
          break;
        case 'shared':
          count = projects.filter((p) => p.linkedAgentIds.length > 0 || p.linkedAgencyIds.length > 0).length;
          break;
        case 'personal':
          count = projects.filter((p) => p.linkedAgentIds.length === 0 && p.linkedAgencyIds.length === 0).length;
          break;
        default:
          count = undefined;
      }
      return { ...item, count };
    });
  }, [projects]);

  // --- Render ---

  if (isLoading) {
    return (
      <WorkspaceShell>
        <ContextNav items={FILTER_ITEMS} activeId={activeFilter} onSelect={(id) => setActiveFilter(id as FilterId)} ariaLabel="Filtros de projetos" />
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <InlineStatus icon="Refresh">Carregando projetos...</InlineStatus>
        </div>
      </WorkspaceShell>
    );
  }

  if (isError) {
    return (
      <WorkspaceShell>
        <ContextNav items={FILTER_ITEMS} activeId={activeFilter} onSelect={(id) => setActiveFilter(id as FilterId)} ariaLabel="Filtros de projetos" />
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <EmptyState
            icon="Flag"
            title="Não foi possível carregar projetos"
            description={error?.message ?? 'Revise a conexão com o serviço local e tente carregar a lista novamente.'}
            density="fill"
            tone="error"
            role="alert"
            actions={[{ label: 'Recarregar projetos', variant: 'primary', onClick: () => void refetch() }]}
          />
        </div>
      </WorkspaceShell>
    );
  }

  return (
    <WorkspaceShell>
      {/* Column 1 — Filter nav */}
      <ContextNav items={filterItemsWithCounts} activeId={activeFilter} onSelect={(id) => setActiveFilter(id as FilterId)} ariaLabel="Filtros de projetos" />

      {/* Column 2 — Project list */}
      <ResourceExplorer
        title="Projetos"
        icon="FolderOpen"
        count={filteredProjects.length}
        searchPlaceholder="Buscar projetos..."
        search={query}
        onSearchChange={setQuery}
        onCreateClick={() => setCreateOpen(true)}
        createLabel="Novo projeto"
      >
        {filteredProjects.length === 0 ? (
          <EmptyState
            icon={projects.length === 0 ? 'FolderOpen' : 'Search'}
            title={projects.length === 0 ? 'Nenhum projeto' : 'Nenhum resultado'}
            description={projects.length === 0 ? 'Crie um projeto para começar.' : 'Ajuste a busca ou o filtro.'}
            density="inline"
            role="note"
          />
        ) : (
          filteredProjects.map((project) => (
            <ResourceListItem
              key={project.id}
              id={project.id}
              name={project.name}
              emoji={project.emoji}
              description={project.description || project.localFolderPath || undefined}
              isActive={selectedProjectId === project.id}
              onSelect={setSelectedProjectId}
              badges={buildBadges(project)}
            />
          ))
        )}
      </ResourceExplorer>

      {/* Column 3 — Project detail / empty state */}
      {selectedProject ? (
        <ProjectDetailContent project={selectedProject} onOpen={handleOpenProject} onDelete={handleDeleteProject} />
      ) : (
        <ContentShell breadcrumbs={['Projetos']} title="Selecione um projeto" icon="FolderOpen">
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 200 }}>
            <EmptyState
              icon="FolderOpen"
              title="Nenhum projeto selecionado"
              description="Selecione um projeto na lista para ver seus detalhes, ou crie um novo projeto."
              density="panel"
              role="note"
            />
          </div>
        </ContentShell>
      )}

      {/* Dialogs */}
      {createOpen && <NewProjectDialog onSubmit={handleNewProject} onClose={() => setCreateOpen(false)} />}
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </WorkspaceShell>
  );
}

// --- Project detail column ---

interface ProjectDetailContentProps {
  project: ProjectListItemResponse;
  onOpen: (projectId: string) => void;
  onDelete: (projectId: string) => void;
}

function ProjectDetailContent({ project, onOpen, onDelete }: ProjectDetailContentProps) {
  const agentCount = project.linkedAgentIds.length;
  const agencyCount = project.linkedAgencyIds.length;

  return (
    <ContentShell
      breadcrumbs={['Projetos', project.name]}
      title={project.name}
      description={project.description}
      emoji={project.emoji}
      icon="FolderOpen"
      headerActions={
        <Button variant="accent" className="lk-blue" size="sm" leftIcon={<Icon name="Arrow" size="sm" />} onClick={() => onOpen(project.id)}>
          Abrir
        </Button>
      }
    >
      <div style={detailSectionStyle}>
        {/* Path */}
        <div style={detailFieldStyle}>
          <span style={detailLabelStyle}>Pasta local</span>
          <span style={detailValueStyle}>{project.localFolderPath || 'Não configurada'}</span>
        </div>

        {/* Last activity */}
        <div style={detailFieldStyle}>
          <span style={detailLabelStyle}>Última atividade</span>
          <span style={detailValueStyle}>{relativeTime(project.updatedAt)} atrás</span>
        </div>

        {/* Linked resources */}
        <div style={detailFieldStyle}>
          <span style={detailLabelStyle}>Recursos vinculados</span>
          <div style={linkedResourcesStyle}>
            <span style={chipStyle}>
              <Icon name="Agents" size="sm" style={{ verticalAlign: 'middle', marginRight: 4 }} />
              {agentCount} agente{agentCount !== 1 ? 's' : ''}
            </span>
            <span style={chipStyle}>
              <Icon name="Agency" size="sm" style={{ verticalAlign: 'middle', marginRight: 4 }} />
              {agencyCount} agência{agencyCount !== 1 ? 's' : ''}
            </span>
          </div>
        </div>

        {/* Recordings TTL if set */}
        {project.recordingsTtlDays && (
          <div style={detailFieldStyle}>
            <span style={detailLabelStyle}>Retenção de gravações</span>
            <span style={detailValueStyle}>
              {project.recordingsTtlDays} dia{project.recordingsTtlDays !== 1 ? 's' : ''}
            </span>
          </div>
        )}

        {/* Quick actions */}
        <div style={detailFieldStyle}>
          <span style={detailLabelStyle}>Ações rápidas</span>
          <div style={quickActionsStyle}>
            <Button variant="default" size="sm" leftIcon={<Icon name="Arrow" size="sm" />} onClick={() => onOpen(project.id)}>
              Abrir projeto
            </Button>
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="Trash" size="sm" />}
              onClick={() => onDelete(project.id)}
              style={{ color: 'var(--lk-red)' }}
            >
              Excluir
            </Button>
          </div>
        </div>
      </div>
    </ContentShell>
  );
}

// --- Helpers ---

function buildBadges(project: ProjectListItemResponse): string[] {
  const badges: string[] = [];
  const agentCount = project.linkedAgentIds.length;
  const agencyCount = project.linkedAgencyIds.length;
  if (agentCount > 0) badges.push(`${agentCount} agente${agentCount !== 1 ? 's' : ''}`);
  if (agencyCount > 0) badges.push(`${agencyCount} agência${agencyCount !== 1 ? 's' : ''}`);
  return badges;
}

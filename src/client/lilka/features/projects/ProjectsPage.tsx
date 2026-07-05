import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { ProjectForm } from '@/client/lilka/components/molecules/ProjectForm';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { ProjectsSidebar } from '@/client/lilka/features/chat/components/ProjectsSidebar';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';
import type { ProjectListItemResponse } from '@/server/lilka/projects/inbound/dtos/project.dto';
import { ProjectActionsMenu } from './components/ProjectActionsMenu';
import { projectWorkspacePath } from './projectWorkspaceStorage';
import { projectSyncOrchestrator } from './sync/ProjectSyncOrchestrator';

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'row',
  height: '100%',
  background: 'var(--lk-bg)',
};

const mainStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'auto',
};

const stateShellStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  minWidth: 0,
};

const overviewStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
};

const eyebrowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  color: 'var(--lk-fg-3)',
  fontSize: 11.5,
  fontWeight: 600,
};

const titleStyle: CSSProperties = {
  margin: '4px 0 0',
  color: 'var(--lk-fg)',
  fontSize: 18,
  lineHeight: 1.25,
  fontWeight: 750,
};

const descriptionStyle: CSSProperties = {
  margin: '6px 0 0',
  color: 'var(--lk-fg-2)',
  fontSize: 13,
  lineHeight: 1.5,
  maxWidth: 680,
};

const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
};

const searchWrapStyle: CSSProperties = {
  position: 'relative',
  flex: '1 1 260px',
  minWidth: 220,
  maxWidth: 520,
};

const searchInputStyle: CSSProperties = {
  width: '100%',
  height: 34,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg)',
  padding: '0 10px 0 32px',
  fontSize: 12.5,
  outline: 'none',
};

const createPanelStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 12,
  background: 'var(--lk-panel)',
  padding: 16,
  maxWidth: 620,
  boxShadow: 'var(--lk-sh-1)',
};

const listStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
  gap: 10,
};

const cardStyle: CSSProperties = {
  minWidth: 0,
  border: '1px solid var(--lk-border)',
  borderRadius: 12,
  background: 'var(--lk-panel)',
  padding: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  boxShadow: 'var(--lk-sh-1)',
};

const cardHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 8,
  minWidth: 0,
};

const projectNameStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
  color: 'var(--lk-fg)',
  fontSize: 13.5,
  fontWeight: 700,
};

const metaGridStyle: CSSProperties = {
  display: 'grid',
  gap: 6,
  color: 'var(--lk-fg-3)',
  fontSize: 11.5,
  lineHeight: 1.45,
};

const metaLineStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  minWidth: 0,
};

const chipRowStyle: CSSProperties = {
  display: 'flex',
  gap: 6,
  flexWrap: 'wrap',
};

const actionRowStyle: CSSProperties = {
  display: 'flex',
  gap: 6,
  flexWrap: 'wrap',
  marginTop: 2,
};

const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Atualização indisponível';
  return `Atualizado em ${dateFormatter.format(date)}`;
}

function ProjectOverviewCard({
  project,
  onOpen,
}: {
  project: ProjectListItemResponse;
  onOpen: (projectId: string, tab?: 'chat' | 'code' | 'cowork' | 'recordings' | 'settings') => void;
}) {
  const agentCount = project.linkedAgentIds.length;
  const agencyCount = project.linkedAgencyIds.length;
  const ttlLabel = project.recordingsTtlDays ? `${project.recordingsTtlDays} dia(s) de gravações` : 'Gravações sem TTL';

  return (
    <article style={cardStyle} aria-label={`Projeto ${project.name}`}>
      <div style={cardHeaderStyle}>
        <button
          type="button"
          onClick={() => onOpen(project.id)}
          style={{
            ...projectNameStyle,
            flex: '1 1 auto',
            border: 0,
            background: 'transparent',
            padding: 0,
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <span aria-hidden style={{ fontSize: 17, lineHeight: 1 }}>
            {project.icon || '📁'}
          </span>
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{project.name}</span>
        </button>
        <ProjectActionsMenu
          project={{
            id: project.id,
            name: project.name,
            icon: project.icon,
            image: project.image,
            description: project.description,
            localFolderPath: project.localFolderPath,
            recordingsTtlDays: project.recordingsTtlDays,
          }}
          size="md"
        />
      </div>

      <div style={metaGridStyle}>
        {project.description && <div style={{ color: 'var(--lk-fg-2)', overflowWrap: 'anywhere' }}>{project.description}</div>}
        <div style={metaLineStyle}>
          <Icon name="FolderOpen" size="sm" />
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {project.localFolderPath || 'Pasta local não configurada'}
          </span>
        </div>
        <div style={metaLineStyle}>
          <Icon name="PlayO" size="sm" />
          <span>{ttlLabel}</span>
        </div>
        <div style={metaLineStyle}>
          <Icon name="Refresh" size="sm" />
          <span>{formatUpdatedAt(project.updatedAt)}</span>
        </div>
      </div>

      <div style={chipRowStyle}>
        <span className="lk-chip">{agentCount} agente(s)</span>
        <span className="lk-chip">{agencyCount} agência(s)</span>
      </div>

      <div style={actionRowStyle}>
        <Button size="sm" variant="accent" leftIcon={<Icon name="Chat" size="sm" />} onClick={() => onOpen(project.id, 'chat')}>
          Chat
        </Button>
        <Button size="sm" leftIcon={<Icon name="Code" size="sm" />} onClick={() => onOpen(project.id, 'code')}>
          Código
        </Button>
        <Button size="sm" leftIcon={<Icon name="Cowork" size="sm" />} onClick={() => onOpen(project.id, 'cowork')}>
          Arquivos
        </Button>
        <Button size="sm" leftIcon={<Icon name="PlayO" size="sm" />} onClick={() => onOpen(project.id, 'recordings')}>
          Gravações
        </Button>
      </div>
    </article>
  );
}

export function ProjectsPage() {
  const navigate = useNavigate();
  const { toast, showSuccess, showError, hideToast } = useToast();
  const { isAuthenticated, isLoading: authLoading, isAuthEnabled } = useAuth();
  const utils = trpc.useUtils();
  const importStartedRef = useRef(false);
  const { projects, isLoading, isError, error, refetch, create } = useProjects();
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const sortedProjects = useMemo(() => [...projects].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()), [projects]);
  const filteredProjects = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return sortedProjects;
    return sortedProjects.filter((project) => {
      const haystack = [project.name, project.description, project.localFolderPath].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(normalized);
    });
  }, [query, sortedProjects]);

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
          navigate(projectWorkspacePath(created.id, 'chat'));
        },
        onError: (err) => showError(err.message ?? 'Erro ao criar projeto'),
      });
    },
    [create, navigate, showError, showSuccess],
  );

  const handleSelectProject = useCallback(
    (projectId: string, tab: 'chat' | 'code' | 'cowork' | 'recordings' | 'settings' = 'chat') => {
      navigate(projectWorkspacePath(projectId, tab));
    },
    [navigate],
  );

  return (
    <div style={rootStyle}>
      <WorkspaceSidebar title="Projects" icon="FolderOpen" ariaLabel="Navegação Projects">
        <ProjectsSidebar projects={projects} activeProjectId={null} onSelectProject={handleSelectProject} onNewProject={handleNewProject} />
      </WorkspaceSidebar>
      <main style={mainStyle} aria-label="Lista de projetos">
        <h1 className="lk-sr-only">Projetos</h1>
        {isLoading ? (
          <div style={stateShellStyle}>
            <InlineStatus icon="Refresh">Carregando projetos.</InlineStatus>
          </div>
        ) : isError ? (
          <EmptyState
            icon="Flag"
            title="Não foi possível carregar projetos"
            description={error?.message ?? 'Revise a conexão com o serviço local e tente carregar a lista novamente.'}
            density="fill"
            tone="error"
            role="alert"
            actions={[{ label: 'Recarregar projetos', variant: 'primary', onClick: () => void refetch() }]}
          />
        ) : projects.length === 0 ? (
          <div style={stateShellStyle}>
            <EmptyState
              icon="FolderOpen"
              title="Crie um projeto"
              description="Projetos agrupam agentes, agências, arquivos, gravações e conversas sob o mesmo contexto de trabalho."
              density="panel"
              role="note"
            >
              {createOpen ? (
                <div style={{ ...createPanelStyle, width: 'min(620px, calc(100vw - 48px))', textAlign: 'left' }}>
                  <ProjectForm onSubmit={handleNewProject} onCancel={() => setCreateOpen(false)} />
                </div>
              ) : (
                <Button variant="accent" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setCreateOpen(true)}>
                  Criar projeto
                </Button>
              )}
            </EmptyState>
          </div>
        ) : (
          <section className="lk-projects-overview" style={overviewStyle} aria-label="Projetos disponíveis">
            <div style={headerStyle}>
              <div style={{ minWidth: 0 }}>
                <div style={eyebrowStyle}>
                  <Icon name="FolderOpen" size="sm" />
                  {projects.length} projeto(s)
                </div>
                <h2 style={titleStyle}>Projetos</h2>
                <p style={descriptionStyle}>
                  Abra um workspace, configure a pasta local, edite retenção de gravações e acompanhe os recursos vinculados sem depender da barra lateral.
                </p>
              </div>
              <Button variant="accent" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setCreateOpen((value) => !value)}>
                {createOpen ? 'Fechar criação' : 'Novo projeto'}
              </Button>
            </div>

            {createOpen && (
              <div style={createPanelStyle}>
                <div style={{ marginBottom: 12, color: 'var(--lk-fg)', fontSize: 14, fontWeight: 700 }}>Novo projeto</div>
                <ProjectForm onSubmit={handleNewProject} onCancel={() => setCreateOpen(false)} />
              </div>
            )}

            <div style={toolbarStyle}>
              <div style={searchWrapStyle}>
                <Icon name="Search" size="sm" style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
                <input
                  aria-label="Buscar projetos na página"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Buscar por nome, descrição ou pasta..."
                  style={searchInputStyle}
                />
              </div>
              <span className="lk-chip">{filteredProjects.length} resultado(s)</span>
            </div>

            {filteredProjects.length > 0 ? (
              <div style={listStyle}>
                {filteredProjects.map((project) => (
                  <ProjectOverviewCard key={project.id} project={project} onOpen={handleSelectProject} />
                ))}
              </div>
            ) : (
              <EmptyState
                icon="Search"
                title="Nenhum projeto encontrado"
                description="Ajuste a busca ou crie um projeto novo para esse contexto."
                density="panel"
                role="note"
                actions={[{ label: 'Limpar busca', onClick: () => setQuery('') }]}
              />
            )}
          </section>
        )}
      </main>
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
}

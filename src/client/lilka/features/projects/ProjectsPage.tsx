import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { trpc } from '@/client/lilka/service';
import type { ProjectListItemResponse } from '@/server/lilka/projects/inbound/dtos/project.dto';
import { NewProjectDialog } from './components/NewProjectDialog';
import { projectWorkspacePath, writeLastActiveProjectId } from './projectWorkspaceStorage';
import { projectSyncOrchestrator } from './sync/ProjectSyncOrchestrator';

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  background: 'var(--lk-bg)',
  overflow: 'auto',
};

const contentStyle: CSSProperties = {
  width: '100%',
  maxWidth: 960,
  margin: '0 auto',
  padding: '32px 24px',
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
};

const stateShellStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  minWidth: 0,
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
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

const listStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
  gap: 10,
};

const cardStyle: CSSProperties = {
  minWidth: 0,
  border: '1px solid var(--lk-border)',
  borderRadius: 12,
  background: 'var(--lk-panel)',
  padding: 14,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  boxShadow: 'var(--lk-sh-1)',
  cursor: 'pointer',
  transition: 'border-color 120ms ease, box-shadow 120ms ease, transform 80ms ease',
  outline: '0 none',
  // biome-ignore lint/style/useNamingConvention: vendor-prefixed CSS property required by React inline styles
  WebkitTapHighlightColor: 'transparent',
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

function ProjectOverviewCard({ project, onOpen }: { project: ProjectListItemResponse; onOpen: (projectId: string) => void }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: composite card with nested interactive controls cannot be a <button>
    <div
      style={cardStyle}
      aria-label={`Projeto ${project.name}`}
      onClick={() => onOpen(project.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(project.id);
        }
      }}
      tabIndex={0}
      role="button"
      className="lk-project-card"
    >
      <div style={cardHeaderStyle}>
        <div style={{ ...projectNameStyle, flex: '1 1 auto' }}>
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{project.name}</span>
        </div>
      </div>

      <div style={metaGridStyle}>
        {project.description && <div style={{ color: 'var(--lk-fg-2)', overflowWrap: 'anywhere' }}>{project.description}</div>}
        <div style={metaLineStyle}>
          <Icon name="FolderOpen" size="sm" />
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {project.localFolderPath || 'Pasta local não configurada'}
          </span>
        </div>
      </div>
    </div>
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

  return (
    <div style={rootStyle}>
      <main style={contentStyle} aria-label="Lista de projetos">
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
              description="Agrupe agentes, agências, arquivos e conversas em um contexto."
              density="panel"
              role="note"
            >
              <Button variant="accent" className="lk-blue" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setCreateOpen(true)}>
                Criar projeto
              </Button>
            </EmptyState>
            {createOpen && <NewProjectDialog onSubmit={handleNewProject} onClose={() => setCreateOpen(false)} />}
          </div>
        ) : (
          <section aria-label="Projetos disponíveis">
            <div style={{ ...headerStyle, justifyContent: 'flex-end' }}>
              <Button variant="accent" className="lk-blue" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setCreateOpen(true)}>
                Novo projeto
              </Button>
            </div>

            {createOpen && <NewProjectDialog onSubmit={handleNewProject} onClose={() => setCreateOpen(false)} />}

            <div style={{ ...toolbarStyle, marginTop: 16 }}>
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
              <div style={{ ...listStyle, marginTop: 16 }}>
                {filteredProjects.map((project) => (
                  <ProjectOverviewCard key={project.id} project={project} onOpen={handleOpenProject} />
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

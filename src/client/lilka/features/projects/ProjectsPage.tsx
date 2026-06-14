import { type CSSProperties, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { ProjectsSidebar } from '@/client/lilka/features/chat/components/ProjectsSidebar';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';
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
};

const stateShellStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  minWidth: 0,
};

export function ProjectsPage() {
  const navigate = useNavigate();
  const { toast, showSuccess, showError, hideToast } = useToast();
  const { isAuthenticated, isLoading: authLoading, isAuthEnabled } = useAuth();
  const utils = trpc.useUtils();
  const importStartedRef = useRef(false);
  const { projects, isLoading, isError, error, refetch, create } = useProjects();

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
          navigate(projectWorkspacePath(created.id, 'chat'));
        },
        onError: (err) => showError(err.message ?? 'Erro ao criar projeto'),
      });
    },
    [create, navigate, showError, showSuccess],
  );

  const handleSelectProject = useCallback(
    (projectId: string) => {
      navigate(projectWorkspacePath(projectId, 'chat'));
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
          <EmptyState
            icon="FolderOpen"
            title="Crie um projeto para compartilhar harness"
            description="Projetos agrupam agentes, agências e memórias da equipe. Abra um projeto para trabalhar em Chat, Code e Cowork com o mesmo contexto."
            density="fill"
            role="note"
          />
        ) : (
          <EmptyState
            icon="FolderOpen"
            title="Selecione um projeto"
            description="Escolha um projeto na barra lateral para abrir o workspace com Chat, Code, Cowork e Harness."
            density="fill"
            role="note"
          />
        )}
      </main>
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
}

// @ts-nocheck
import { type CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { ProjectsMainPane } from '@/client/lilka/features/chat/components/ProjectsMainPane';
import { ProjectsSidebar } from '@/client/lilka/features/chat/components/ProjectsSidebar';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';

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
  const { sidebarCollapsed, setSidebarCollapsed } = useWorkspaceChrome();
  const { toast, showSuccess, showInfo, showError, hideToast } = useToast();
  const {
    projects,
    isLoading: isLoadingProjects,
    isError: isProjectsError,
    error: projectsError,
    refetch: refetchProjects,
    create: createProject,
    linkAgent,
    unlinkAgent,
    linkAgency,
    unlinkAgency,
  } = useProjects();
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const { conversations: projectConversations } = useProjectConversations(activeProjectId);
  const { create: createConversation } = useConversations({ surface: 'chat' });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });
  const agents = useMemo(() => agentsQuery.data ?? [], [agentsQuery.data]);
  const agencies = useMemo(() => agenciesQuery.data ?? [], [agenciesQuery.data]);

  useEffect(() => {
    if (projects.length === 0) {
      if (activeProjectId) setActiveProjectId(null);
      return;
    }
    if (!activeProjectId || !projects.some((project) => project.id === activeProjectId)) {
      setActiveProjectId(projects[0]?.id ?? null);
    }
  }, [activeProjectId, projects]);

  const activeProject = activeProjectId ? (projects.find((project) => project.id === activeProjectId) ?? null) : null;

  const handleNewProject = useCallback(
    (values: ProjectFormValues) => {
      createProject.mutate(values, {
        onSuccess: (created) => {
          setActiveProjectId(created.id);
          showSuccess('Projeto criado');
        },
        onError: (err) => showError(err.message ?? 'Erro ao criar projeto'),
      });
    },
    [createProject, showError, showSuccess],
  );

  const handleStartConversation = useCallback(
    async ({ targetId, title }: { targetId: string; title?: string }) => {
      if (!activeProjectId) return;
      await createConversation.mutateAsync({
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        targetId,
        title: title ?? 'Nova conversa',
        projectId: activeProjectId,
      });
      showSuccess('Conversa criada no projeto');
    },
    [activeProjectId, createConversation, showSuccess],
  );

  const mutateProjectRelation = useCallback(
    (mutation, payload, successMessage: string, errorMessage: string) => {
      mutation.mutate(payload, {
        onSuccess: () => showSuccess(successMessage),
        onError: (err) => showError(err.message ?? errorMessage),
      });
    },
    [showError, showSuccess],
  );

  return (
    <div style={rootStyle}>
      <WorkspaceSidebar title="Projects" icon="FolderOpen" ariaLabel="Navegação Projects">
        <ProjectsSidebar projects={projects} activeProjectId={activeProjectId} onSelectProject={setActiveProjectId} onNewProject={handleNewProject} />
      </WorkspaceSidebar>
      <main style={mainStyle} aria-label="Gerenciamento de projetos">
        <h1 className="lk-sr-only">Gerenciamento de projetos</h1>
        {isLoadingProjects ? (
          <div style={stateShellStyle}>
            <InlineStatus icon="Refresh">Carregando projetos, vínculos e conversas recentes.</InlineStatus>
          </div>
        ) : isProjectsError ? (
          <EmptyState
            icon="Flag"
            title="Não foi possível carregar projetos"
            description={projectsError?.message ?? 'Revise a conexão com o serviço local e tente carregar a lista novamente.'}
            density="fill"
            tone="error"
            role="alert"
            actions={[{ label: 'Recarregar projetos', variant: 'primary', onClick: () => void refetchProjects() }]}
          />
        ) : projects.length === 0 ? (
          <EmptyState
            icon="FolderOpen"
            title="Crie um projeto para agrupar o trabalho"
            description="Use Novo projeto na barra lateral para reunir conversas, agentes e agências do mesmo contexto."
            density="fill"
            role="note"
          />
        ) : (
          <ProjectsMainPane
            project={activeProject}
            projects={projects}
            conversations={projectConversations.filter((conversation) => (conversation.surface ?? ConversationSurface.CHAT) === ConversationSurface.CHAT)}
            agents={agents}
            agencies={agencies}
            isSidebarCollapsed={sidebarCollapsed}
            onExpandSidebar={() => setSidebarCollapsed(false)}
            onSelectProject={setActiveProjectId}
            onStartConversation={handleStartConversation}
            onOpenAgencyTasks={(agencyId) => {
              showInfo('Abra Agencies para executar e acompanhar as tarefas desta agência.');
              navigate(`/agencies?agency=${agencyId}`);
            }}
            onLinkAgent={(agentId) =>
              activeProjectId &&
              mutateProjectRelation(linkAgent, { projectId: activeProjectId, agentId }, 'Agente adicionado ao projeto', 'Erro ao adicionar agente')
            }
            onUnlinkAgent={(agentId) =>
              activeProjectId &&
              mutateProjectRelation(unlinkAgent, { projectId: activeProjectId, agentId }, 'Agente removido do projeto', 'Erro ao remover agente')
            }
            onLinkAgency={(agencyId) =>
              activeProjectId &&
              mutateProjectRelation(linkAgency, { projectId: activeProjectId, agencyId }, 'Agência adicionada ao projeto', 'Erro ao adicionar agência')
            }
            onUnlinkAgency={(agencyId) =>
              activeProjectId &&
              mutateProjectRelation(unlinkAgency, { projectId: activeProjectId, agencyId }, 'Agência removida do projeto', 'Erro ao remover agência')
            }
          />
        )}
      </main>
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
}

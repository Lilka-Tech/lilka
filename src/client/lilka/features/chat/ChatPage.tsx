import { type CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConversationKindBadge } from '@/client/lilka/components/atoms/ConversationKindBadge';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import {
  displayChatAgentName,
  findDefaultChatAgent,
  findTurboAgent,
  isBuiltInChatAgent,
} from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { messageContentToText } from '@/client/lilka/components/molecules/MessageContent';
import type { ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { SidebarViewToggle } from '@/client/lilka/components/molecules/SidebarViewToggle';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { AgentConfigView } from '@/client/lilka/features/console/views/AgentsView/AgentConfigView';
import { NewAgentDialog } from '@/client/lilka/features/console/views/AgentsView/NewAgentDialog';
import { NewAgencyDialog } from '@/client/lilka/features/console/views/NewAgencyDialog';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';
import { useRootPromptFileCandidates } from '@/client/lilka/features/workspace-files';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { ConversationListItemResponse, ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { AgenciesSidebar } from './components/AgenciesSidebar';
import { AgencyKanbanPane } from './components/AgencyKanbanPane';
import { AgentsSidebar } from './components/AgentsSidebar';
import { ChatActionsMenu } from './components/ChatActionsMenu';
import { ChatComposer, type ChatComposerAttachment } from './components/ChatComposer';
import { ChatSidebar } from './components/ChatSidebar';
import { MessagesList } from './components/MessagesList';
import { ProjectsMainPane } from './components/ProjectsMainPane';
import { ProjectsSidebar } from './components/ProjectsSidebar';
import { RenameDialog } from './components/RenameDialog';
import { ShareDialog } from './components/ShareDialog';
import { type ChatAssistantMode, type PendingInitialSend, useChatShellState } from './hooks/useChatShellState';
import { uploadAttachments } from './uploadAttachments';

const rootStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  minHeight: 0,
  minWidth: 0,
  background: 'var(--lk-bg)',
};

const mainStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  minHeight: 0,
  background: 'var(--lk-bg)',
};

const headerStyle: CSSProperties = {
  padding: '10px 20px',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
};

const emptyStateStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 14,
  padding: 32,
};

type ChatAgent = { id: string; name: string; description?: string | null; emoji?: string | null };
type ChatAgency = {
  id: string;
  name: string;
  description?: string | null;
  emoji?: string | null;
  steps?: { name: string; agent?: { name?: string | null } | null }[];
};

type ClientConversationListItem = Omit<ConversationListItemResponse, 'createdAt' | 'updatedAt'> & {
  createdAt: string;
  updatedAt: string;
};

type ClientConversationResponse = Omit<ConversationResponse, 'createdAt' | 'updatedAt'> & {
  createdAt: string;
  updatedAt: string;
};

const CHAT_REFERENCE_DATA_STALE_TIME_MS = 30_000;

function resolveAssistantForMode(
  mode: ChatAssistantMode,
  defaultAgent: ChatAgent | null | undefined,
  turboAgent: ChatAgent | null | undefined,
): ChatAgent | null {
  if (mode === 'turbo') return turboAgent ?? defaultAgent ?? null;
  return defaultAgent ?? turboAgent ?? null;
}

function titleFromPrompt(text: string, attachments: ChatComposerAttachment[]): string {
  const firstLine = text
    .trim()
    .split('\n')
    .find((line) => line.trim().length > 0)
    ?.trim();
  const title = firstLine || attachments[0]?.name || 'Nova conversa';
  return title.length > 64 ? `${title.slice(0, 61)}...` : title;
}

function downloadBlob(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportConversationAsJson(conversation: ConversationResponse) {
  const payload = {
    id: conversation.id,
    title: conversation.title,
    kind: conversation.kind,
    surface: conversation.surface,
    targetId: conversation.targetId,
    targetName: conversation.targetName ?? null,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    messages: conversation.messages,
  };
  const filename = `${conversation.title.replace(/[^\w-]+/g, '_') || 'conversa'}.json`;
  downloadBlob(filename, JSON.stringify(payload, null, 2), 'application/json');
}

function exportConversationAsMarkdown(conversation: ConversationResponse) {
  const lines: string[] = [];
  lines.push(`# ${conversation.title}`);
  lines.push('');
  lines.push(`- **Tipo:** ${conversation.kind}`);
  if (conversation.targetName) lines.push(`- **Agente/Agência:** ${conversation.targetName}`);
  lines.push(`- **Criada em:** ${conversation.createdAt}`);
  lines.push('');
  for (const msg of conversation.messages) {
    const label = msg.role === 'user' ? 'Usuário' : msg.role === 'assistant' ? 'Assistente' : msg.role;
    lines.push(`## ${label}`);
    lines.push('');
    lines.push(messageContentToText(msg.content));
    lines.push('');
  }
  const filename = `${conversation.title.replace(/[^\w-]+/g, '_') || 'conversa'}.md`;
  downloadBlob(filename, lines.join('\n'), 'text/markdown');
}

export function ChatPage() {
  const navigate = useNavigate();
  const {
    activeConversationId,
    setActiveConversationId,
    isDraftOpen,
    setIsDraftOpen,
    activeProjectId,
    activeAgencyId,
    setActiveAgencyId,
    activeAgentId,
    setActiveAgentId,
    assistantMode,
    setAssistantMode,
    pendingInitialSend,
    setPendingInitialSend,
    sidebarView,
    setSidebarView,
    newAgencyOpen,
    setNewAgencyOpen,
    newAgentOpen,
    setNewAgentOpen,
    handleStartDraft,
    handleInitialSendConsumed,
    handleSelectProject,
    handleOpenAgencyTasks,
    handleSelectAgency,
    handleSidebarViewChange,
    handleClearProject,
    handleSelectConversation,
    handleManageAgent: _handleManageAgent,
  } = useChatShellState();
  const { conversations: allConversations, create } = useConversations({ surface: 'chat' });
  const { projects, create: createProject, linkAgent, unlinkAgent, linkAgency, unlinkAgency } = useProjects();
  const { conversations: projectConversations } = useProjectConversations(activeProjectId);
  const { sidebarCollapsed, setSidebarCollapsed } = useWorkspaceChrome();
  const { toast, showInfo, showError, showSuccess, hideToast } = useToast();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: CHAT_REFERENCE_DATA_STALE_TIME_MS });
  const agents = useMemo(() => (agentsQuery.data ?? []) as ChatAgent[], [agentsQuery.data]);
  const defaultAgent = useMemo(() => findDefaultChatAgent(agents), [agents]);
  const turboAgent = useMemo(() => findTurboAgent(agents), [agents]);
  const editableAgents = useMemo(() => agents.filter((agent) => !isBuiltInChatAgent(agent)), [agents]);

  // Query agencies to feed AgenciesSidebar
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: CHAT_REFERENCE_DATA_STALE_TIME_MS });
  const agencies = useMemo(() => (agenciesQuery.data ?? []) as ChatAgency[], [agenciesQuery.data]);
  const typedAllConversations = allConversations as unknown as ClientConversationListItem[];
  const typedProjectConversations = projectConversations as unknown as ClientConversationListItem[];
  const targetIdentity = useMemo(() => {
    const map = new Map<string, { name: string; emoji?: string | null }>();
    for (const agent of agents) map.set(`agent:${agent.id}`, { name: agent.name, emoji: agent.emoji });
    for (const agency of agencies) map.set(`agency:${agency.id}`, { name: agency.name, emoji: agency.emoji });
    return map;
  }, [agencies, agents]);

  // Agent delete state management (Req 5.5)
  const [pendingDeleteAgent, setPendingDeleteAgent] = useState(false);
  const [deleteAgentError, setDeleteAgentError] = useState<string | null>(null);
  const [agentToDelete, setAgentToDelete] = useState<AgentResponse | null>(null);
  const utils = trpc.useUtils();
  const deleteAgentMutation = trpc.agentRouter.deleteAgent.useMutation({
    onSuccess: () => {
      setPendingDeleteAgent(false);
      setDeleteAgentError(null);
      const remaining = editableAgents.filter((agent) => agent.id !== agentToDelete?.id);
      setActiveAgentId(remaining[0]?.id ?? null);
      setAgentToDelete(null);
      void utils.agentRouter.queryAgents.invalidate();
    },
    onError: (err) => {
      setDeleteAgentError(err.message || 'Falha ao excluir agente.');
    },
  });

  // When a project is active, show only its conversations; otherwise show all.
  const conversations = useMemo(() => {
    if (activeProjectId) {
      // Filter project conversations to only chat-surface ones
      return typedProjectConversations.filter((c) => (c.surface ?? ConversationSurface.CHAT) === ConversationSurface.CHAT);
    }
    return typedAllConversations;
  }, [activeProjectId, typedProjectConversations, typedAllConversations]);

  const targetConversationCounts = useMemo(() => {
    const agents: Record<string, number> = {};
    for (const conversation of typedAllConversations) {
      if (conversation.kind === ConversationKind.AGENT && conversation.targetId) {
        agents[conversation.targetId] = (agents[conversation.targetId] ?? 0) + 1;
      }
    }
    return { agents };
  }, [typedAllConversations]);

  const sidebarCounts = useMemo(
    () => ({
      conversations: conversations.length,
      projects: projects.length,
      agents: editableAgents.length,
      agencies: agencies.length,
    }),
    [agencies.length, conversations.length, editableAgents.length, projects.length],
  );

  // Auto-select most recent conversation on first load.
  useEffect(() => {
    if (!activeConversationId && !isDraftOpen && conversations.length > 0) {
      setActiveConversationId(conversations[0]?.id ?? null);
    }
  }, [conversations, activeConversationId, isDraftOpen, setActiveConversationId]);

  // If the selected conversation disappears (deleted or project changed), fall back.
  useEffect(() => {
    if (activeConversationId && !conversations.find((c) => c.id === activeConversationId)) {
      setActiveConversationId(conversations[0]?.id ?? null);
    }
  }, [conversations, activeConversationId, setActiveConversationId]);

  const active = isDraftOpen ? null : (conversations.find((c) => c.id === activeConversationId) ?? null);
  const activeKind = active?.kind;
  const activeTargetId = active?.targetId;
  const turboAgentId = turboAgent?.id;
  const activeProject = useMemo(
    () => (activeProjectId ? (projects.find((project) => project.id === activeProjectId) ?? null) : null),
    [activeProjectId, projects],
  );

  useEffect(() => {
    if (activeKind !== ConversationKind.AGENT) return;
    if (turboAgentId && activeTargetId === turboAgentId) {
      setAssistantMode('turbo');
      return;
    }
    setAssistantMode('default');
  }, [activeKind, activeTargetId, turboAgentId, setAssistantMode]);

  useEffect(() => {
    if (editableAgents.length === 0) {
      if (activeAgentId) setActiveAgentId(null);
      return;
    }
    if (!activeAgentId || !editableAgents.some((agent) => agent.id === activeAgentId)) {
      setActiveAgentId(editableAgents[0]?.id ?? null);
    }
  }, [activeAgentId, editableAgents, setActiveAgentId]);

  useEffect(() => {
    if (sidebarView !== 'agencies' || activeAgencyId || agencies.length === 0) return;
    setActiveAgencyId(agencies[0]?.id ?? null);
  }, [activeAgencyId, agencies, sidebarView, setActiveAgencyId]);

  const handleStartDraftSend = useCallback(
    async (text: string, attachments: ChatComposerAttachment[]) => {
      const selectedAgent = resolveAssistantForMode(assistantMode, defaultAgent, turboAgent);
      if (!selectedAgent) {
        showError(assistantMode === 'turbo' ? 'Turbo não está disponível' : 'Assistente Geral não está disponível');
        return;
      }

      const uploaded = await uploadAttachments(attachments, showError);
      if (attachments.length > 0 && uploaded.length === 0 && text.trim().length === 0) return;
      if (uploaded.length < attachments.length) {
        showInfo(`${attachments.length - uploaded.length} anexo(s) com falha no upload`);
      }

      const next = await create.mutateAsync({
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        targetId: selectedAgent.id,
        title: titleFromPrompt(text, attachments),
        ...(activeProjectId ? { projectId: activeProjectId } : {}),
      });

      setPendingInitialSend({ conversationId: next.id, text, attachments: uploaded.length > 0 ? uploaded : undefined });
      setIsDraftOpen(false);
      setActiveConversationId(next.id);
    },
    [activeProjectId, assistantMode, create, defaultAgent, setActiveConversationId, setIsDraftOpen, setPendingInitialSend, showError, showInfo, turboAgent],
  );

  const handleAssistantModeChange = useCallback(
    (mode: ChatAssistantMode) => {
      if (mode === 'turbo' && !turboAgent) {
        showError('Turbo não está disponível');
        return;
      }
      setAssistantMode(mode);
    },
    [setAssistantMode, showError, turboAgent],
  );

  const handleNewProject = useCallback(
    (values: ProjectFormValues) => {
      createProject.mutate(values, {
        onSuccess: (created) => {
          handleSelectProject(created.id);
          showSuccess('Projeto criado');
        },
        onError: (err) => showError(err.message ?? 'Erro ao criar projeto'),
      });
    },
    [createProject, handleSelectProject, showSuccess, showError],
  );

  const handleStartProjectConversation = useCallback(
    async ({ targetId, title }: { targetId: string; title?: string }) => {
      if (!activeProjectId) return;
      const next = await create.mutateAsync({
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        targetId,
        title: title ?? 'Nova conversa',
        projectId: activeProjectId,
      });
      setActiveConversationId(next.id);
      setSidebarView('conversations');
    },
    [activeProjectId, create, setActiveConversationId, setSidebarView],
  );

  const handleLinkProjectAgent = useCallback(
    (agentId: string) => {
      if (!activeProjectId) return;
      linkAgent.mutate(
        { projectId: activeProjectId, agentId },
        {
          onSuccess: () => showSuccess('Agente adicionado ao projeto'),
          onError: (err) => showError(err.message ?? 'Erro ao adicionar agente'),
        },
      );
    },
    [activeProjectId, linkAgent, showError, showSuccess],
  );

  const handleUnlinkProjectAgent = useCallback(
    (agentId: string) => {
      if (!activeProjectId) return;
      unlinkAgent.mutate(
        { projectId: activeProjectId, agentId },
        {
          onSuccess: () => showInfo('Agente removido do projeto'),
          onError: (err) => showError(err.message ?? 'Erro ao remover agente'),
        },
      );
    },
    [activeProjectId, showError, showInfo, unlinkAgent],
  );

  const handleLinkProjectAgency = useCallback(
    (agencyId: string) => {
      if (!activeProjectId) return;
      linkAgency.mutate(
        { projectId: activeProjectId, agencyId },
        {
          onSuccess: () => showSuccess('Agência adicionada ao projeto'),
          onError: (err) => showError(err.message ?? 'Erro ao adicionar agência'),
        },
      );
    },
    [activeProjectId, linkAgency, showError, showSuccess],
  );

  const handleUnlinkProjectAgency = useCallback(
    (agencyId: string) => {
      if (!activeProjectId) return;
      unlinkAgency.mutate(
        { projectId: activeProjectId, agencyId },
        {
          onSuccess: () => showInfo('Agência removida do projeto'),
          onError: (err) => showError(err.message ?? 'Erro ao remover agência'),
        },
      );
    },
    [activeProjectId, showError, showInfo, unlinkAgency],
  );

  const handleRequestDeleteAgent = useCallback((agent: AgentResponse) => {
    setAgentToDelete(agent);
    setDeleteAgentError(null);
    setPendingDeleteAgent(true);
  }, []);

  const handleConfirmDeleteAgent = useCallback(() => {
    if (agentToDelete) {
      deleteAgentMutation.mutate({ id: agentToDelete.id });
    }
  }, [agentToDelete, deleteAgentMutation]);

  // Determine which sidebar to render
  const renderSidebar = () => {
    if (sidebarView === 'projects') {
      return (
        <WorkspaceSidebar title="Chat" icon="Chat" ariaLabel="Lista de projetos">
          <div style={{ padding: '10px 10px 0' }}>
            <SidebarViewToggle view={sidebarView} onChange={handleSidebarViewChange} counts={sidebarCounts} />
          </div>
          <ProjectsSidebar projects={projects} activeProjectId={activeProjectId} onSelectProject={handleSelectProject} onNewProject={handleNewProject} />
        </WorkspaceSidebar>
      );
    }

    if (sidebarView === 'agencies') {
      return (
        <WorkspaceSidebar title="Chat" icon="Chat" ariaLabel="Lista de agências">
          <div style={{ padding: '10px 10px 0' }}>
            <SidebarViewToggle view={sidebarView} onChange={handleSidebarViewChange} counts={sidebarCounts} />
          </div>
          <AgenciesSidebar
            agencies={agencies}
            activeAgencyId={activeAgencyId}
            onSelectAgency={handleSelectAgency}
            onNewAgency={() => setNewAgencyOpen(true)}
            isLoading={agenciesQuery.isLoading}
          />
        </WorkspaceSidebar>
      );
    }

    if (sidebarView === 'agents') {
      return (
        <WorkspaceSidebar title="Chat" icon="Chat" ariaLabel="Lista de agentes">
          <div style={{ padding: '10px 10px 0' }}>
            <SidebarViewToggle view={sidebarView} onChange={handleSidebarViewChange} counts={sidebarCounts} />
          </div>
          <AgentsSidebar
            agents={editableAgents}
            activeAgentId={activeAgentId}
            onSelectAgent={setActiveAgentId}
            onNewAgent={() => setNewAgentOpen(true)}
            isLoading={agentsQuery.isLoading}
            conversationCountByAgentId={targetConversationCounts.agents}
          />
        </WorkspaceSidebar>
      );
    }

    // Default: conversations
    return (
      <ChatSidebar
        conversations={conversations as unknown as ConversationListItemResponse[]}
        activeId={isDraftOpen ? null : activeConversationId}
        onSelect={handleSelectConversation}
        onNewChat={handleStartDraft}
        sidebarView={sidebarView}
        onSidebarViewChange={handleSidebarViewChange}
        activeProjectId={activeProjectId}
        onClearProject={handleClearProject}
        viewCounts={sidebarCounts}
        targetIdentity={targetIdentity}
      />
    );
  };

  // Determine which main pane to render
  const renderMainPane = () => {
    if (sidebarView === 'projects') {
      return (
        <ProjectsMainPane
          project={activeProject}
          projects={projects}
          conversations={typedProjectConversations.filter((conversation) => (conversation.surface ?? ConversationSurface.CHAT) === ConversationSurface.CHAT)}
          agents={agents}
          agencies={agencies}
          isSidebarCollapsed={sidebarCollapsed}
          onExpandSidebar={() => setSidebarCollapsed(false)}
          onSelectProject={handleSelectProject}
          onStartConversation={handleStartProjectConversation}
          onOpenAgencyTasks={handleOpenAgencyTasks}
          onLinkAgent={handleLinkProjectAgent}
          onUnlinkAgent={handleUnlinkProjectAgent}
          onLinkAgency={handleLinkProjectAgency}
          onUnlinkAgency={handleUnlinkProjectAgency}
        />
      );
    }

    // When agents view is active and an agent is selected, show AgentConfigView (Req 5.1)
    if (sidebarView === 'agents' && activeAgentId) {
      const selectedAgent = editableAgents.find((agent) => agent.id === activeAgentId);
      if (selectedAgent) {
        return (
          <AgentConfigView
            key={selectedAgent.id}
            agent={selectedAgent as unknown as AgentResponse}
            onSelectAgent={setActiveAgentId}
            onRequestDelete={handleRequestDeleteAgent}
            isDeleting={deleteAgentMutation.isPending}
            onConversationSelected={handleSelectConversation}
          />
        );
      }
    }

    // When an agency is selected, show the Kanban pane
    if (activeAgencyId) {
      return (
        <AgencyKanbanPane
          agencyId={activeAgencyId}
          isSidebarCollapsed={sidebarCollapsed}
          onExpandSidebar={() => setSidebarCollapsed(false)}
          onAgencyDeleted={() => setActiveAgencyId(null)}
        />
      );
    }

    // Otherwise show the active conversation or empty state
    if (active) {
      return (
        <ActiveChatPane
          conversation={active}
          isSidebarCollapsed={sidebarCollapsed}
          onExpandSidebar={() => setSidebarCollapsed(false)}
          onConversationDeleted={() => setActiveConversationId(null)}
          onToastInfo={showInfo}
          onToastError={showError}
          onToastSuccess={showSuccess}
          onManageAgent={() => navigate('/agents')}
          assistantMode={assistantMode}
          onAssistantModeChange={handleAssistantModeChange}
          defaultAgent={defaultAgent}
          turboAgent={turboAgent}
          pendingInitialSend={pendingInitialSend}
          onInitialSendConsumed={handleInitialSendConsumed}
          onNewChat={handleStartDraft}
        />
      );
    }

    return (
      <EmptyState
        onSend={handleStartDraftSend}
        isSidebarCollapsed={sidebarCollapsed}
        onExpandSidebar={() => setSidebarCollapsed(false)}
        defaultAgentName={defaultAgent?.name}
        assistantMode={assistantMode}
        onAssistantModeChange={handleAssistantModeChange}
        turboAgentAvailable={!!turboAgent}
      />
    );
  };

  return (
    <div style={rootStyle}>
      {renderSidebar()}
      <div style={mainStyle}>{renderMainPane()}</div>
      <ToastRenderer toast={toast} hideToast={hideToast} />
      {newAgencyOpen && (
        <NewAgencyDialog
          onClose={() => setNewAgencyOpen(false)}
          onCreated={(agencyId) => {
            setActiveAgencyId(agencyId);
            setNewAgencyOpen(false);
          }}
        />
      )}
      {newAgentOpen && (
        <NewAgentDialog
          onClose={() => setNewAgentOpen(false)}
          onCreated={(agentId) => {
            setActiveAgentId(agentId);
            setNewAgentOpen(false);
          }}
        />
      )}
      <ConfirmDialog
        isOpen={pendingDeleteAgent}
        title="Excluir agente"
        message={`Tem certeza que deseja excluir "${agentToDelete?.name || 'este agente'}"? Esta ação não pode ser desfeita.`}
        confirmLabel="Excluir"
        cancelLabel="Cancelar"
        variant="danger"
        isPending={deleteAgentMutation.isPending}
        errorMessage={deleteAgentError}
        onConfirm={handleConfirmDeleteAgent}
        onCancel={() => {
          setPendingDeleteAgent(false);
          setDeleteAgentError(null);
          setAgentToDelete(null);
        }}
      />
    </div>
  );
}

interface ActiveChatPaneProps {
  conversation: ClientConversationListItem;
  isSidebarCollapsed: boolean;
  onExpandSidebar: () => void;
  onConversationDeleted: () => void;
  onToastInfo: (message: string) => void;
  onToastError: (message: string) => void;
  onToastSuccess: (message: string) => void;
  onManageAgent: (agentId: string) => void;
  assistantMode: ChatAssistantMode;
  onAssistantModeChange: (mode: ChatAssistantMode) => void;
  defaultAgent: ChatAgent | null | undefined;
  turboAgent: ChatAgent | null | undefined;
  pendingInitialSend: PendingInitialSend | null;
  onInitialSendConsumed: (conversationId: string) => void;
  onNewChat: () => void;
}

/**
 * ActiveChatPane — header (with agent/agency name + ConversationKindBadge +
 * Compartilhar + kebab) + MessagesList + composer. Agent conversations stream
 * through `useConversationStream`; agency conversations expose task creation
 * instead of accepting direct messages.
 */
function ActiveChatPane({
  conversation,
  isSidebarCollapsed,
  onExpandSidebar,
  onConversationDeleted,
  onToastInfo,
  onToastError,
  onToastSuccess,
  onManageAgent,
  assistantMode,
  onAssistantModeChange,
  defaultAgent,
  turboAgent,
  pendingInitialSend,
  onInitialSendConsumed,
  onNewChat,
}: ActiveChatPaneProps) {
  // Stable taskId per conversation (client-synthesized until backend exposes one).
  const taskId = useMemo(() => {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID();
    }
    // Fallback for environments without crypto.randomUUID
    return `task-${conversation.id}-${Date.now()}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id]);

  const selectedAssistant = resolveAssistantForMode(assistantMode, defaultAgent, turboAgent);
  const assistantModeAvailable = assistantMode === 'turbo' ? Boolean(turboAgent) : Boolean(defaultAgent ?? turboAgent);
  const conversationTargetId = typeof conversation.targetId === 'string' ? conversation.targetId : undefined;
  const { messages, streaming, send, error, isLoading } = useConversationStream({
    conversationId: conversation.id,
    agentId: conversation.kind === ConversationKind.AGENT ? selectedAssistant?.id : conversationTargetId,
    taskId,
  });

  // Fetch the full agent record for `kind === 'agent'` so the assistant bubble
  // shows the canonical name (e.g. "Assistente Geral") instead of a truncated
  // `targetName` snapshot persisted on the conversation row.
  const agentQuery = trpc.agentRouter.queryAgentById.useQuery(
    { id: conversationTargetId ?? '' },
    { enabled: conversation.kind === ConversationKind.AGENT && Boolean(conversationTargetId) },
  );
  const agent = agentQuery.data as ChatAgent | undefined;
  const resolvedAgentName = agent?.name ?? (typeof conversation.targetName === 'string' ? conversation.targetName : null);
  const canManageAgent = conversation.kind === ConversationKind.AGENT && agent ? !isBuiltInChatAgent(agent) : false;
  const promptFileCandidates = useRootPromptFileCandidates('code');

  // Fetch agency steps (names only) when this is an agency conversation, to
  // drive `AgencyFlowInline`. Skipped for agent-kind conversations.
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery(
    { id: conversationTargetId ?? '' },
    { enabled: conversation.kind === ConversationKind.AGENCY && Boolean(conversationTargetId) },
  );
  const agency = agencyQuery.data as ChatAgency | undefined;

  const agencySteps = useMemo(() => {
    if (conversation.kind !== ConversationKind.AGENCY) return undefined;
    if (!agency?.steps || agency.steps.length === 0) return undefined;
    return agency.steps.map((s) => s.agent?.name ?? s.name);
  }, [conversation.kind, agency]);

  const [shareOpen, setShareOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  const { update, remove } = useConversations({ surface: 'chat' });

  useEffect(() => {
    if (!pendingInitialSend || pendingInitialSend.conversationId !== conversation.id || streaming || isLoading) return;
    onInitialSendConsumed(conversation.id);
    void send(pendingInitialSend.text, pendingInitialSend.attachments);
  }, [conversation.id, isLoading, onInitialSendConsumed, pendingInitialSend, send, streaming]);

  const handleMenuAction = (action: 'rename' | 'delete' | 'export-json' | 'export-md') => {
    if (action === 'rename') {
      setRenameError(null);
      setRenameOpen(true);
      return;
    }
    if (action === 'delete') {
      if (!window.confirm('Deletar esta conversa? Esta ação não pode ser desfeita.')) return;
      remove.mutate(
        { id: conversation.id },
        {
          onSuccess: () => {
            onConversationDeleted();
            onToastInfo('Conversa deletada');
          },
          onError: (err) => onToastError(err.message ?? 'Erro ao deletar conversa'),
        },
      );
      return;
    }
    if (action === 'export-json' || action === 'export-md') {
      const snapshot: ClientConversationResponse = {
        id: conversation.id,
        title: conversation.title,
        kind: conversation.kind,
        surface: conversation.surface,
        targetId: conversationTargetId ?? '',
        targetName: typeof conversation.targetName === 'string' ? conversation.targetName : null,
        pinned: conversation.pinned,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
        messages,
      };
      if (action === 'export-json') exportConversationAsJson(snapshot as unknown as ConversationResponse);
      else exportConversationAsMarkdown(snapshot as unknown as ConversationResponse);
      onToastSuccess('Exportação iniciada');
    }
  };

  const handleRenameConfirm = (nextTitle: string) => {
    setRenameError(null);
    update.mutate(
      { id: conversation.id, title: nextTitle },
      {
        onSuccess: () => {
          setRenameOpen(false);
          onToastSuccess('Conversa renomeada');
        },
        onError: (err) => setRenameError(err.message ?? 'Erro ao renomear'),
      },
    );
  };

  return (
    <>
      <div style={headerStyle}>
        {isSidebarCollapsed && (
          <Button variant="ghost" size="sm" iconOnly onClick={onExpandSidebar} aria-label="Abrir lista">
            <Icon name="Menu" size="sm" />
          </Button>
        )}
        <ConversationKindBadge kind={conversation.kind} />
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {conversation.kind === ConversationKind.AGENCY
            ? `${agency?.emoji ? `${agency.emoji} ` : ''}${agency?.name ?? (typeof conversation.targetName === 'string' ? conversation.targetName : null) ?? 'Agência'}`
            : displayChatAgentName(resolvedAgentName)}
        </span>
        <div style={{ flex: 1 }} />
        {canManageAgent && (
          <Button size="sm" onClick={() => conversationTargetId && onManageAgent(conversationTargetId)}>
            Gerenciar
          </Button>
        )}
        <Button variant="primary" size="sm" onClick={onNewChat}>
          <Icon name="Plus" size="sm" /> Nova conversa
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setShareOpen(true)}>
          <Icon name="Copy" size="sm" /> Compartilhar
        </Button>
        <ChatActionsMenu onAction={handleMenuAction} />
      </div>

      <MessagesList
        conversation={
          {
            id: conversation.id,
            title: conversation.title,
            kind: conversation.kind,
            surface: conversation.surface,
            targetId: conversationTargetId,
            targetName: resolvedAgentName,
            pinned: conversation.pinned,
            createdAt: conversation.createdAt,
            updatedAt: conversation.updatedAt,
            messages,
          } as unknown as ConversationResponse
        }
        streaming={streaming}
        agencySteps={agencySteps}
      />

      {error && (
        <div style={{ padding: '6px 20px', fontSize: 11.5, color: 'var(--lk-danger, var(--lk-fg-3))', textAlign: 'center' }} role="alert">
          {error.message}
        </div>
      )}

      {conversation.kind === ConversationKind.AGENCY ? (
        <AgencyTaskComposer
          agencyId={conversation.targetId ?? ''}
          disabled={isLoading || streaming !== null}
          onCreated={() => onToastSuccess('Task criada')}
          onError={onToastError}
        />
      ) : (
        <ChatComposer
          onSend={async (text, attachments) => {
            const uploaded = await uploadAttachments(attachments, onToastError);
            if (attachments.length > 0 && uploaded.length === 0 && text.trim().length === 0) {
              return;
            }
            if (uploaded.length < attachments.length) {
              onToastInfo(`${attachments.length - uploaded.length} anexo(s) com falha no upload`);
            }
            if (selectedAssistant && conversation.targetId !== selectedAssistant.id) {
              await update.mutateAsync({ id: conversation.id, targetId: selectedAssistant.id });
            }
            await send(text, uploaded.length > 0 ? uploaded : undefined);
          }}
          disabled={isLoading || streaming !== null}
          fileCandidates={promptFileCandidates}
          assistantMode={assistantMode}
          onAssistantModeChange={onAssistantModeChange}
          turboAvailable={assistantModeAvailable}
        />
      )}

      <ShareDialog isOpen={shareOpen} onClose={() => setShareOpen(false)} conversationId={conversation.id} onToast={onToastSuccess} />
      <RenameDialog
        isOpen={renameOpen}
        initialValue={conversation.title}
        isPending={update.isPending}
        errorMessage={renameError}
        onCancel={() => setRenameOpen(false)}
        onConfirm={handleRenameConfirm}
      />
    </>
  );
}

function AgencyTaskComposer({
  agencyId,
  disabled,
  onCreated,
  onError,
}: {
  agencyId: string;
  disabled?: boolean;
  onCreated: () => void;
  onError: (message: string) => void;
}) {
  return (
    <div style={{ width: '100%', padding: '12px 20px 20px', display: 'flex', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: 720 }}>
        <AgencyTaskCreateForm agencyId={agencyId} disabled={disabled} compact onCreated={() => onCreated()} onError={onError} />
      </div>
    </div>
  );
}

interface EmptyStateProps {
  onSend: (text: string, attachments: ChatComposerAttachment[]) => void | Promise<void>;
  isSidebarCollapsed: boolean;
  onExpandSidebar: () => void;
  defaultAgentName?: string;
  assistantMode: ChatAssistantMode;
  onAssistantModeChange: (mode: ChatAssistantMode) => void;
  turboAgentAvailable?: boolean;
}

function EmptyState({
  onSend,
  isSidebarCollapsed,
  onExpandSidebar,
  defaultAgentName,
  assistantMode,
  onAssistantModeChange,
  turboAgentAvailable = false,
}: EmptyStateProps) {
  return (
    <>
      <div style={headerStyle}>
        {isSidebarCollapsed && (
          <Button variant="ghost" size="sm" iconOnly onClick={onExpandSidebar} aria-label="Abrir lista">
            <Icon name="Menu" size="sm" />
          </Button>
        )}
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg-2)' }}>Studio</div>
      </div>
      <div style={emptyStateStyle}>
        <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--lk-fg)' }}>Nova conversa</div>
        <div style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', textAlign: 'center', maxWidth: 360 }}>
          {defaultAgentName ? `Comece com ${displayChatAgentName(defaultAgentName)}.` : 'Assistente Geral não está disponível.'}
        </div>
        <ChatComposer onSend={onSend} assistantMode={assistantMode} onAssistantModeChange={onAssistantModeChange} turboAvailable={turboAgentAvailable} />
      </div>
    </>
  );
}

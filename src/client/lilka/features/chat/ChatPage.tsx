import { type CSSProperties, type ReactNode, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import lilkaLogo from '@/client/lilka/assets/lilka-logo.png';
import type { AgentAgencyPickerValue } from '@/client/lilka/components/molecules/AgentAgencyPicker';
import { findDefaultChatAgent, isBuiltInChatAgent } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { GlobalWorkspaceNotice } from '@/client/lilka/components/molecules/GlobalWorkspaceNotice';
import { messageContentToText } from '@/client/lilka/components/molecules/MessageContent';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { isAcpAgent } from '@/client/lilka/features/agents/agentPresentation';
import { ConversationActivity } from '@/client/lilka/features/conversation-debugger';
import { readActiveWorkspaceRoot } from '@/client/lilka/features/projects/components/GitBranchBar/workspaceRootStorage';
import { projectAgenciesPath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import type { ProjectScope } from '@/client/lilka/features/projects/types';
import { useRootPromptFileCandidates } from '@/client/lilka/features/workspace-files';
import { useAcpWarmSession } from '@/client/lilka/hooks/useAcpWarmSession';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { trpc } from '@/client/lilka/service';
import type { ConversationListItemResponse, ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { useWorkspaceSurfaceActive } from '../projects/contexts/WorkspaceSurfaceActivityContext';
import { AgencyConversationExecutionPanel } from './components/AgencyConversationExecutionPanel/AgencyConversationExecutionPanel';
import { ChangesPanel, type CommentKey, type CommentsMap, makeCommentKey, type ReviewCommentContext } from './components/ChangesPanel';
import { type ChatAction } from './components/ChatActionsMenu';
import { ChatComposer, type ChatComposerAttachment, isReviewCommentAttachment, type ReviewCommentAttachment } from './components/ChatComposer';
import { type ChatCategory, ChatContextNav } from './components/ChatContextNav/ChatContextNav';
import { type ActiveConversationMenuOptions, ChatSidebar } from './components/ChatSidebar';
import { MessagesList } from './components/MessagesList';
import { RenameDialog } from './components/RenameDialog';
import { ShareDialog } from './components/ShareDialog';
import { pickPreferredConversation } from './conversationPresentation';
import { type PendingInitialSend, useChatShellState } from './hooks/useChatShellState';
import { useConversationChanges } from './hooks/useConversationChanges';
import { uploadAttachments } from './uploadAttachments';

const mainClassName = 'flex-1 flex flex-col min-w-0 min-height-0 bg-bg';
const paneChromeClassName = 'flex-1 flex flex-col min-h-0 min-w-0 relative';
const emptyStateClassName = 'flex-1 flex flex-col items-center justify-center gap-3.5 p-8';

type ChatAgent = {
  id: string;
  name: string;
  description?: string | null;
  emoji?: string | null;
  acpProvider?: { id: string; name: string; command: string; args?: string[]; envData?: Record<string, string> | null } | null;
  executionSequence?: Array<{ type: string; id: string; name: string; command?: string; provider?: { id: string; name: string } | null }>;
};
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

function titleFromPrompt(text: string, attachments: ChatComposerAttachment[]): string {
  const firstLine = text
    .trim()
    .split('\n')
    .find((line) => line.trim().length > 0)
    ?.trim();
  const firstAttachment = attachments[0];
  const attachmentLabel =
    firstAttachment && (isReviewCommentAttachment(firstAttachment) ? `${firstAttachment.filePath}:${firstAttachment.line}` : firstAttachment.name);
  const title = firstLine || attachmentLabel || 'Nova conversa';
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

export interface ChatPageProps {
  projectScope?: ProjectScope | null;
  hideContextNav?: boolean;
  category?: ChatCategory;
  sidebarHeader?: ReactNode;
}

export function ChatPage({ projectScope = null, hideContextNav = false, category, sidebarHeader }: ChatPageProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [shareConversationId, setShareConversationId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ id: string; title: string } | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [activeConversationMenu, setActiveConversationMenu] = useState<ActiveConversationMenuOptions>({});
  const activePaneMenuRef = useRef<((action: ChatAction) => void) | null>(null);
  const [internalChatCategory, setInternalChatCategory] = useState<ChatCategory>('all');
  const chatCategory = category ?? internalChatCategory;
  const { chatSidebarHidden } = useWorkspaceChrome();
  const {
    activeConversationId,
    setActiveConversationId,
    isDraftOpen,
    setIsDraftOpen,
    selectedAgentId,
    setSelectedAgentId,
    pendingInitialSend,
    setPendingInitialSend,
    handleInitialSendConsumed,
    handleSelectConversation,
    handleStartDraft,
    handleManageAgent,
    getDraft,
    setDraft,
    clearDraft,
  } = useChatShellState();
  const { conversations: globalConversations, create, update, remove, isFetching: isFetchingGlobal } = useConversations({ surface: 'chat' });
  const { conversations: projectScopedConversations, isFetching: isFetchingProject } = useProjectConversations(projectScope?.projectId);
  const isFetchingConversations = projectScope ? isFetchingProject : isFetchingGlobal;
  const { toast, showInfo, showError, showSuccess, hideToast } = useToast();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, {
    staleTime: CHAT_REFERENCE_DATA_STALE_TIME_MS,
  });
  const agents = useMemo(() => {
    const globalAgents = (agentsQuery.data ?? []) as ChatAgent[];
    if (!projectScope) return globalAgents;
    const linkedAgents = projectScope.linkedAgents as ChatAgent[];
    const linkedIds = new Set(linkedAgents.map((agent) => agent.id));
    const builtInAgents = globalAgents.filter((agent) => isBuiltInChatAgent(agent) && !linkedIds.has(agent.id));
    return [...linkedAgents, ...builtInAgents];
  }, [agentsQuery.data, projectScope]);
  const defaultAgent = useMemo(() => findDefaultChatAgent(agents), [agents]);

  const agencies = useMemo(() => {
    if (projectScope) return projectScope.linkedAgencies as ChatAgency[];
    return [];
  }, [projectScope]);

  const scopedChatConversations = useMemo(
    () =>
      projectScopedConversations.filter(
        (conversation) => (conversation.surface ?? ConversationSurface.CHAT) === ConversationSurface.CHAT && conversation.kind !== ConversationKind.AGENCY,
      ) as unknown as ClientConversationListItem[],
    [projectScopedConversations],
  );
  const typedAllConversations = (
    projectScope
      ? scopedChatConversations
      : (globalConversations as unknown as ClientConversationListItem[]).filter((conversation) => conversation.kind !== ConversationKind.AGENCY)
  ) as ClientConversationListItem[];
  const targetIdentity = useMemo(() => {
    const map = new Map<string, { name: string; emoji?: string | null }>();
    for (const agent of agents) map.set(`agent:${agent.id}`, { name: agent.name, emoji: agent.emoji });
    for (const agency of agencies) map.set(`agency:${agency.id}`, { name: agency.name });
    return map;
  }, [agencies, agents]);

  // --- Category filtering ---
  const categoryCounts = useMemo(() => {
    const active = typedAllConversations.filter((conversation) => !conversation.archived);
    const archived = typedAllConversations.filter((conversation) => conversation.archived);
    return {
      all: active.length,
      archived: archived.length,
      'by-agent': active.length,
    } as Record<ChatCategory, number>;
  }, [typedAllConversations]);

  const filteredConversations = useMemo(() => {
    switch (chatCategory) {
      case 'archived':
        return typedAllConversations.filter((conversation) => conversation.archived);
      case 'by-agent':
        return typedAllConversations.filter((conversation) => !conversation.archived); // Sidebar groups by agent
      default:
        return typedAllConversations.filter((conversation) => !conversation.archived);
    }
  }, [chatCategory, typedAllConversations]);

  // Auto-selection and fallback should not reopen a conversation the user archived.
  const conversations = typedAllConversations.filter((conversation) => !conversation.archived);

  useEffect(() => {
    if (!activeConversationId || !projectScope) return;
    const activeConversation = projectScopedConversations.find((conversation) => conversation.id === activeConversationId);
    if (activeConversation?.kind !== ConversationKind.AGENCY) return;
    navigate(projectAgenciesPath(projectScope.projectId, activeConversation.targetId ?? undefined));
    setActiveConversationId(null);
  }, [activeConversationId, navigate, projectScope, projectScopedConversations, setActiveConversationId]);

  useEffect(() => {
    const conversationId = searchParams.get('conversation');
    const agentId = searchParams.get('agent');
    const agencyId = searchParams.get('agency');
    const nextParams = new URLSearchParams(searchParams);
    let changed = false;

    if (conversationId) {
      setActiveConversationId(conversationId);
      setIsDraftOpen(false);
      nextParams.delete('conversation');
      changed = true;
    }
    if (agentId) {
      setSelectedAgentId(agentId);
      setIsDraftOpen(true);
      setActiveConversationId(null);
      nextParams.delete('agent');
      changed = true;
    }
    if (agencyId) {
      if (projectScope) {
        navigate(projectAgenciesPath(projectScope.projectId, agencyId));
      }
      nextParams.delete('agency');
      changed = true;
    }
    if (changed) setSearchParams(nextParams, { replace: true });
  }, [navigate, projectScope, searchParams, setActiveConversationId, setIsDraftOpen, setSearchParams, setSelectedAgentId]);

  // Auto-select the most recent conversation that already has content; otherwise open a draft.
  useEffect(() => {
    if (!activeConversationId && !isDraftOpen && conversations.length > 0) {
      const preferred = pickPreferredConversation(conversations);
      if (preferred) {
        setActiveConversationId(preferred.id);
        return;
      }
      setIsDraftOpen(true);
    }
  }, [conversations, activeConversationId, isDraftOpen, setActiveConversationId, setIsDraftOpen]);

  // If the selected conversation disappears (deleted, filtered, or project changed), fall back.
  useEffect(() => {
    if (isFetchingConversations) return;
    if (!activeConversationId) return;

    if (conversations.find((c) => c.id === activeConversationId)) return;

    const rawConversation = projectScope
      ? projectScopedConversations.find((conversation) => conversation.id === activeConversationId)
      : (globalConversations as unknown as ClientConversationListItem[]).find((conversation) => conversation.id === activeConversationId);

    if (rawConversation?.kind === ConversationKind.AGENCY && projectScope) {
      navigate(projectAgenciesPath(projectScope.projectId, rawConversation.targetId ?? undefined));
      setActiveConversationId(null);
      return;
    }

    const preferred = pickPreferredConversation(conversations);
    if (preferred) {
      setActiveConversationId(preferred.id);
      return;
    }
    setActiveConversationId(null);
    setIsDraftOpen(true);
  }, [
    activeConversationId,
    conversations,
    globalConversations,
    isFetchingConversations,
    navigate,
    projectScope,
    projectScopedConversations,
    setActiveConversationId,
    setIsDraftOpen,
  ]);

  const active = isDraftOpen ? null : (conversations.find((c) => c.id === activeConversationId) ?? null);
  const activeKind = active?.kind;
  const activeTargetId = active?.targetId;

  useEffect(() => {
    if (activeKind === ConversationKind.AGENT && activeTargetId) {
      setSelectedAgentId(activeTargetId);
      return;
    }
    if (isDraftOpen && defaultAgent?.id) {
      setSelectedAgentId((current) => current ?? defaultAgent.id);
    }
  }, [activeKind, activeTargetId, defaultAgent?.id, isDraftOpen, setSelectedAgentId]);

  // Shared by `EmptyState` and the "quick agent" side-quest composer in
  // `ActiveChatPane` (03.7): both create a fresh AGENT conversation and hand
  // off the first message via `pendingInitialSend`.
  const startAgentConversation = useCallback(
    async (agentId: string, text: string, attachments: ChatComposerAttachment[]) => {
      const selectedAgent = agents.find((agent) => agent.id === agentId) ?? null;
      if (!selectedAgent) {
        showError('Agente selecionado não está disponível');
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
        targetName: selectedAgent.name,
        title: titleFromPrompt(text, attachments),
        ...(projectScope ? { projectId: projectScope.projectId } : {}),
        ...(projectScope
          ? {
              workspaceRootSelection: Object.fromEntries(
                (projectScope.project.gitRepositories ?? [])
                  .map((repositoryPath) => [repositoryPath, readActiveWorkspaceRoot(projectScope.projectId, repositoryPath)] as const)
                  .filter((entry): entry is readonly [string, string] => Boolean(entry[1])),
              ),
            }
          : {}),
      });

      setPendingInitialSend({ conversationId: next.id, text, attachments: uploaded.length > 0 ? uploaded : undefined });
      setIsDraftOpen(false);
      setActiveConversationId(next.id);
    },
    [agents, create, projectScope, setActiveConversationId, setIsDraftOpen, setPendingInitialSend, showError, showInfo],
  );

  const handleStartDraftSend = useCallback(
    async (text: string, attachments: ChatComposerAttachment[], target?: AgentAgencyPickerValue | null) => {
      if (!target || target.kind !== 'agent') {
        showError('Escolha um agente para iniciar a conversa');
        return;
      }
      await startAgentConversation(target.id, text, attachments);
    },
    [showError, startAgentConversation],
  );

  const handleStartAgentDraft = useCallback(() => {
    handleStartDraft();
  }, [handleStartDraft]);

  // Share/rename/delete/archive live on each sidebar row. Export, inspect, and
  // manage-agent also live there for the active conversation, delegated to the
  // loaded pane via `activePaneMenuRef`.
  const handleSidebarConversationAction = useCallback(
    (conversationId: string, action: 'share' | 'rename' | 'delete' | 'archive' | 'unarchive' | ChatAction) => {
      if (action === 'manage-agent' || action === 'inspect' || action === 'export-json' || action === 'export-md') {
        if (conversationId === activeConversationId) activePaneMenuRef.current?.(action);
        return;
      }
      if (action === 'share') {
        setShareConversationId(conversationId);
        return;
      }
      if (action === 'rename') {
        const target = conversations.find((conversation) => conversation.id === conversationId);
        setRenameError(null);
        setRenameTarget({ id: conversationId, title: target?.title ?? '' });
        return;
      }
      if (action === 'archive' || action === 'unarchive') {
        update.mutate(
          { id: conversationId, archived: action === 'archive' },
          {
            onSuccess: () => {
              if (action === 'archive' && activeConversationId === conversationId) setActiveConversationId(null);
              showInfo(action === 'archive' ? 'Conversa arquivada' : 'Conversa desarquivada');
            },
            onError: (err) => showError(err.message ?? 'Erro ao atualizar conversa'),
          },
        );
        return;
      }
      if (!window.confirm('Deletar esta conversa? Esta ação não pode ser desfeita.')) return;
      remove.mutate(
        { id: conversationId },
        {
          onSuccess: () => {
            if (activeConversationId === conversationId) setActiveConversationId(null);
            showInfo('Conversa deletada');
          },
          onError: (err) => showError(err.message ?? 'Erro ao deletar conversa'),
        },
      );
    },
    [activeConversationId, conversations, remove, setActiveConversationId, showError, showInfo, update.mutate],
  );

  const handleRenameConfirm = (nextTitle: string) => {
    if (!renameTarget) return;
    setRenameError(null);
    update.mutate(
      { id: renameTarget.id, title: nextTitle },
      {
        onSuccess: () => {
          setRenameTarget(null);
          showSuccess('Conversa renomeada');
        },
        onError: (err) => setRenameError(err.message ?? 'Erro ao renomear'),
      },
    );
  };

  const handleRegisterActivePaneMenu = useCallback((handler: ((action: ChatAction) => void) | null, options: ActiveConversationMenuOptions) => {
    activePaneMenuRef.current = handler;
    setActiveConversationMenu((previous) => {
      if (!handler) {
        return previous.canManageAgent === undefined && previous.canInspect === undefined ? previous : {};
      }
      if (previous.canManageAgent === options.canManageAgent && previous.canInspect === options.canInspect) {
        return previous;
      }
      return options;
    });
  }, []);

  // Determine which sidebar to render
  const renderSidebar = () => {
    if (chatSidebarHidden) return null;
    return (
      <ChatSidebar
        conversations={filteredConversations as unknown as ConversationListItemResponse[]}
        activeId={isDraftOpen ? null : activeConversationId}
        onSelect={handleSelectConversation}
        onNewConversation={handleStartAgentDraft}
        onConversationAction={handleSidebarConversationAction}
        activeConversationMenu={activeConversationMenu}
        targetIdentity={targetIdentity}
        groupByAgent={chatCategory === 'by-agent'}
        header={sidebarHeader}
      />
    );
  };

  // Determine which main pane to render
  const renderMainPane = () => {
    if (isDraftOpen) {
      return (
        <EmptyState
          onSend={async (text, attachments, target) => {
            await handleStartDraftSend(text, attachments, target);
            clearDraft('new');
          }}
          agents={agents}
          selectedAgentId={selectedAgentId}
          onSelectedAgentChange={setSelectedAgentId}
          allowedAgentIds={projectScope ? agents.map((agent) => agent.id) : undefined}
          draftValue={getDraft('new').text}
          onDraftValueChange={(text) => setDraft('new', text, getDraft('new').attachments)}
          draftAttachments={getDraft('new').attachments}
          onDraftAttachmentsChange={(attachments) => setDraft('new', getDraft('new').text, attachments)}
          projectScope={projectScope}
        />
      );
    }

    if (active) {
      return (
        <ActiveChatPane
          conversation={active}
          onToastInfo={showInfo}
          onToastError={showError}
          onToastSuccess={showSuccess}
          onManageAgent={handleManageAgent}
          selectedAgentId={selectedAgentId}
          onSelectedAgentChange={setSelectedAgentId}
          agents={agents}
          updateConversation={update}
          pendingInitialSend={pendingInitialSend}
          onInitialSendConsumed={handleInitialSendConsumed}
          draftValue={getDraft(active.id).text}
          onDraftValueChange={(text) => setDraft(active.id, text, getDraft(active.id).attachments)}
          draftAttachments={getDraft(active.id).attachments}
          onDraftAttachmentsChange={(attachments) => setDraft(active.id, getDraft(active.id).text, attachments)}
          onClearDraft={() => clearDraft(active.id)}
          projectScope={projectScope}
          onRegisterMenuHandler={handleRegisterActivePaneMenu}
        />
      );
    }

    return null;
  };

  const mainColumnClassName = projectScope ? mainClassName : `${mainClassName} flex flex-col min-h-0`;

  return (
    <WorkspaceShell>
      {!hideContextNav && <ChatContextNav activeCategory={chatCategory} onCategoryChange={setInternalChatCategory} counts={categoryCounts} />}
      {renderSidebar()}
      <div className={mainColumnClassName}>
        {!projectScope && <GlobalWorkspaceNotice surface="chat" />}
        <main className={`${mainClassName} flex-1 min-h-0`} aria-label={projectScope ? `Chat do projeto ${projectScope.project.name}` : 'Conversa'}>
          <h1 className="lk-sr-only">{projectScope ? `Chat · ${projectScope.project.name}` : 'Chat'}</h1>
          {renderMainPane()}
        </main>
      </div>
      <ToastRenderer toast={toast} hideToast={hideToast} />
      <ShareDialog
        isOpen={Boolean(shareConversationId)}
        conversationId={shareConversationId ?? ''}
        onClose={() => setShareConversationId(null)}
        onToast={showSuccess}
      />
      <RenameDialog
        isOpen={Boolean(renameTarget)}
        initialValue={renameTarget?.title ?? ''}
        isPending={update.isPending}
        errorMessage={renameError}
        onCancel={() => {
          setRenameTarget(null);
          setRenameError(null);
        }}
        onConfirm={handleRenameConfirm}
      />
    </WorkspaceShell>
  );
}

const activityOverlayStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  zIndex: 12,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

interface ActiveChatPaneProps {
  conversation: ClientConversationListItem;
  onToastInfo: (message: string) => void;
  onToastError: (message: string) => void;
  onToastSuccess: (message: string) => void;
  onManageAgent: (agentId: string) => void;
  selectedAgentId: string | null;
  onSelectedAgentChange: (agentId: string) => void;
  agents: ChatAgent[];
  /** Lifted to `ChatPage` so rename (from any sidebar row, or export snapshots) share one mutation instance. */
  updateConversation: ReturnType<typeof useConversations>['update'];
  pendingInitialSend: PendingInitialSend | null;
  onInitialSendConsumed: (conversationId: string) => void;
  draftValue: string;
  onDraftValueChange: (value: string) => void;
  draftAttachments: ChatComposerAttachment[];
  onDraftAttachmentsChange: (attachments: ChatComposerAttachment[]) => void;
  onClearDraft: () => void;
  projectScope?: ProjectScope | null;
  onRegisterMenuHandler?: (handler: ((action: ChatAction) => void) | null, options: ActiveConversationMenuOptions) => void;
}

/**
 * ActiveChatPane — agent conversations stream through `useConversationStream`.
 * Agency conversations render only the task execution panel (no chat composer).
 */
function ActiveChatPane({
  conversation,
  onToastInfo,
  onToastError,
  onToastSuccess,
  onManageAgent,
  selectedAgentId,
  onSelectedAgentChange,
  agents,
  updateConversation,
  pendingInitialSend,
  onInitialSendConsumed,
  draftValue,
  onDraftValueChange,
  draftAttachments,
  onDraftAttachmentsChange,
  onClearDraft,
  projectScope = null,
  onRegisterMenuHandler,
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

  const conversationTargetId = typeof conversation.targetId === 'string' ? conversation.targetId : undefined;
  // Fetch the full agent record for `kind === 'agent'` so the assistant bubble
  // shows the canonical name (e.g. "Assistente Geral") instead of a truncated
  // `targetName` snapshot persisted on the conversation row.
  const agentQuery = trpc.agentRouter.queryAgentById.useQuery(
    { id: conversationTargetId ?? '' },
    { enabled: conversation.kind === ConversationKind.AGENT && Boolean(conversationTargetId) },
  );
  const agent = agentQuery.data as ChatAgent | undefined;
  const resolvedAgentName = agent?.name ?? (typeof conversation.targetName === 'string' ? conversation.targetName : null);
  const selectedAssistant =
    conversation.kind === ConversationKind.AGENT
      ? (agents.find((item) => item.id === selectedAgentId) ??
        agent ??
        (conversationTargetId ? { id: conversationTargetId, name: resolvedAgentName ?? 'Agente' } : null))
      : null;
  const acpProvider = selectedAssistant && isAcpAgent(selectedAssistant as ChatAgent) ? ((selectedAssistant as ChatAgent).acpProvider ?? null) : null;
  const warmAgentId = selectedAssistant?.id ?? null;
  const projectId = projectScope?.projectId ?? conversation.projectId ?? null;
  const [debugOpen, setDebugOpen] = useState(false);
  const workspaceCwd = projectScope?.project.localFolderPath ?? undefined;
  const acpWarm = useAcpWarmSession({
    projectId,
    conversationId: conversation.id,
    agentId: warmAgentId,
    workspaceCwd,
    enabled: Boolean(acpProvider && warmAgentId && projectId),
  });
  const { messages, streaming, send, error, isLoading } = useConversationStream({
    conversationId: conversation.id,
    agentId: conversation.kind === ConversationKind.AGENT ? selectedAssistant?.id : conversationTargetId,
    warmSessionId: acpWarm.warmSessionId,
    taskId,
    context: workspaceCwd ? { currentPath: workspaceCwd } : undefined,
  });
  const canManageAgent = conversation.kind === ConversationKind.AGENT && agent ? !isBuiltInChatAgent(agent) : false;
  const promptFileCandidates = useRootPromptFileCandidates('code', {
    includeGitIgnoredFilter: false,
    projectRoot: projectScope?.project?.localFolderPath || undefined,
    projectRootRequired: !!projectScope,
  });

  // Fetch agency steps (names only) when this is an agency conversation, to
  // drive `AgencyFlowInline`. Skipped for agent-kind conversations.
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery(
    { id: conversationTargetId ?? '' },
    { enabled: conversation.kind === ConversationKind.AGENCY && Boolean(conversationTargetId) },
  );
  const agency = agencyQuery.data as ChatAgency | undefined;
  const resolvedTargetName =
    conversation.kind === ConversationKind.AGENCY
      ? (agency?.name ?? (typeof conversation.targetName === 'string' ? conversation.targetName : null))
      : resolvedAgentName;

  const isAgencyConversation = conversation.kind === ConversationKind.AGENCY;

  const conversationDetailQuery = trpc.conversationRouter.queryConversationById.useQuery({ id: conversation.id }, { enabled: isAgencyConversation });

  const resolvedLinkedTaskId =
    (conversationDetailQuery.data as { linkedTaskId?: string | null } | undefined)?.linkedTaskId ?? conversation.linkedTaskId ?? null;

  const handleComposerAgentChange = useCallback(
    async (agentId: string) => {
      onSelectedAgentChange(agentId);
      if (conversation.kind !== ConversationKind.AGENT || conversationTargetId === agentId) return;

      const nextAgent = agents.find((item) => item.id === agentId);
      if (!nextAgent) {
        onToastError('Agente selecionado não está disponível');
        return;
      }

      await updateConversation.mutateAsync({ id: conversation.id, targetId: nextAgent.id, targetName: nextAgent.name });
      onToastSuccess('Agente da conversa atualizado');
    },
    [agents, conversation.id, conversation.kind, conversationTargetId, onSelectedAgentChange, onToastError, onToastSuccess, updateConversation],
  );

  useEffect(() => {
    if (!pendingInitialSend || pendingInitialSend.conversationId !== conversation.id || streaming || isLoading) return;
    onInitialSendConsumed(conversation.id);
    void send(pendingInitialSend.text, pendingInitialSend.attachments);
  }, [conversation.id, isLoading, onInitialSendConsumed, pendingInitialSend, send, streaming]);

  const handleMenuAction = useCallback(
    (action: ChatAction) => {
      if (action === 'inspect') {
        setDebugOpen(true);
        return;
      }
      if (action === 'manage-agent') {
        if (conversationTargetId) onManageAgent(conversationTargetId);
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
    },
    [
      conversation.createdAt,
      conversation.id,
      conversation.kind,
      conversation.pinned,
      conversation.surface,
      conversation.targetName,
      conversation.title,
      conversation.updatedAt,
      conversationTargetId,
      messages,
      onManageAgent,
      onToastSuccess,
    ],
  );

  const handleMenuActionRef = useRef(handleMenuAction);
  handleMenuActionRef.current = handleMenuAction;

  const dispatchMenuAction = useCallback((action: ChatAction) => {
    handleMenuActionRef.current(action);
  }, []);

  useEffect(() => {
    onRegisterMenuHandler?.(dispatchMenuAction, { canManageAgent, canInspect: Boolean(projectId) });
    return () => onRegisterMenuHandler?.(null, {});
  }, [canManageAgent, dispatchMenuAction, onRegisterMenuHandler, projectId]);

  useEffect(() => {
    setDebugOpen(false);
  }, []);

  if (isAgencyConversation && conversationTargetId) {
    return (
      <div className={paneChromeClassName} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, position: 'relative' }}>
        <AgencyConversationExecutionPanel
          agencyId={conversationTargetId}
          agencyName={resolvedTargetName}
          linkedTaskId={resolvedLinkedTaskId}
          conversationTitle={conversation.title}
          conversationCreatedAt={conversation.createdAt}
          projectId={projectScope?.projectId ?? null}
        />
        {debugOpen && projectId && (
          <div style={activityOverlayStyle}>
            <ConversationActivity projectId={projectId} conversationId={conversation.id} messages={messages} overlay onClose={() => setDebugOpen(false)} />
          </div>
        )}
      </div>
    );
  }

  return (
    <ActiveChatPaneWithChanges
      conversation={conversation}
      conversationTargetId={conversationTargetId}
      resolvedTargetName={resolvedTargetName}
      messages={messages}
      streaming={streaming}
      error={error}
      isLoading={isLoading}
      send={send}
      draftValue={draftValue}
      onDraftValueChange={onDraftValueChange}
      draftAttachments={draftAttachments}
      onDraftAttachmentsChange={onDraftAttachmentsChange}
      onClearDraft={onClearDraft}
      onToastInfo={onToastInfo}
      onToastError={onToastError}
      selectedAssistant={selectedAssistant}
      updateConversation={updateConversation}
      promptFileCandidates={promptFileCandidates}
      agents={agents}
      selectedAgentId={selectedAgentId}
      handleComposerAgentChange={handleComposerAgentChange}
      acpProvider={acpProvider}
      warmAgentId={warmAgentId}
      acpWarm={acpWarm}
      projectScope={projectScope}
      debugOpen={debugOpen}
      onDebugClose={() => setDebugOpen(false)}
    />
  );
}

// ─── Split Layout Constants ────────────────────────────────────────────────────

const CHANGES_PANEL_MIN_WIDTH = 320;
const CHANGES_PANEL_DEFAULT_WIDTH = 400;
const CHANGES_PANEL_COMPACT_QUERY = '(max-width: 1100px)';

const splitContainerStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'row',
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  position: 'relative',
};

const chatColumnStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  minHeight: 0,
  position: 'relative',
};

const resizeHandleStyle: CSSProperties = {
  width: 5,
  cursor: 'col-resize',
  background: 'transparent',
  flexShrink: 0,
  position: 'relative',
  zIndex: 2,
};

const resizeHandleBarStyle: CSSProperties = {
  position: 'absolute',
  top: 0,
  bottom: 0,
  left: 2,
  width: 1,
  background: 'var(--lk-border)',
  transition: 'background 0.15s',
};

function clampPanelWidth(value: number): number {
  return Math.max(CHANGES_PANEL_MIN_WIDTH, Math.round(value));
}

/**
 * ActiveChatPaneWithChanges — wraps the agent conversation UI with the optional
 * ChangesPanel split. This separation avoids adding too much state to the main
 * ActiveChatPane component while keeping props pass-through clean.
 */
function ActiveChatPaneWithChanges({
  conversation,
  conversationTargetId,
  resolvedTargetName,
  messages,
  streaming,
  error,
  isLoading,
  send,
  draftValue,
  onDraftValueChange,
  draftAttachments,
  onDraftAttachmentsChange,
  onClearDraft,
  onToastInfo,
  onToastError,
  selectedAssistant,
  updateConversation,
  promptFileCandidates,
  agents,
  selectedAgentId,
  handleComposerAgentChange,
  acpProvider,
  warmAgentId,
  acpWarm,
  projectScope,
  debugOpen,
  onDebugClose,
}: {
  conversation: ClientConversationListItem;
  conversationTargetId: string | undefined;
  resolvedTargetName: string | null;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — messages shape varies by source
  messages: any[];
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — streaming state from useConversationStream
  streaming: any;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — error shape from hook
  error: any;
  isLoading: boolean;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — attachments vary
  send: (text: string, attachments?: any[]) => Promise<void>;
  draftValue: string;
  onDraftValueChange: (value: string) => void;
  draftAttachments: ChatComposerAttachment[];
  onDraftAttachmentsChange: (attachments: ChatComposerAttachment[]) => void;
  onClearDraft: () => void;
  onToastInfo: (message: string) => void;
  onToastError: (message: string) => void;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — agent shape
  selectedAssistant: any;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — mutation instance
  updateConversation: any;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — prompt file candidates
  promptFileCandidates: any;
  agents: ChatAgent[];
  selectedAgentId: string | null;
  handleComposerAgentChange: (agentId: string) => Promise<void>;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — ACP provider shape
  acpProvider: any;
  warmAgentId: string | null;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — ACP warm session shape
  acpWarm: any;
  projectScope?: ProjectScope | null;
  debugOpen: boolean;
  onDebugClose: () => void;
}) {
  const isWorkspaceSurfaceActive = useWorkspaceSurfaceActive();
  const { chatChangesPanelHidden, panelSizes, setPanelSize, setChatChangesPanelHidden } = useWorkspaceChrome();
  const [isCompactViewport, setIsCompactViewport] = useState(() => typeof window !== 'undefined' && window.matchMedia(CHANGES_PANEL_COMPACT_QUERY).matches);
  const showChangesPanel = !chatChangesPanelHidden && Boolean(projectScope);
  const renderChangesPanel = showChangesPanel && isWorkspaceSurfaceActive;

  // ─── Changes Panel State ───────────────────────────────────────────
  const projectId = projectScope?.projectId ?? null;
  const {
    changes,
    revisionId,
    diffVersion,
    scopeId,
    snapshotId,
    changeVersion,
    freshness,
    repositories,
    lineage,
    promotion,
    readOnly: changesReadOnly,
    isLoading: changesLoading,
    error: changesError,
    refetch: refetchChanges,
  } = useConversationChanges({
    conversationId: conversation.id,
    projectId,
    taskId: conversation.linkedTaskId ?? null,
    // Lineage metadata drives the integration countdown even while the diff
    // drawer is hidden. The default project resolves to lineage:null.
    enabled: Boolean(projectId),
  });

  const [focusedCommentKey, setFocusedCommentKey] = useState<CommentKey | null>(null);
  const comments = useMemo<CommentsMap>(
    () => new Map(draftAttachments.filter(isReviewCommentAttachment).map((attachment) => [makeCommentKey(attachment), attachment.comment])),
    [draftAttachments],
  );

  const setPendingFeedback = trpc.workspaceLineageRouter.setWorkspacePendingFeedback.useMutation({ onSuccess: refetchChanges });
  const setScopePendingFeedback = trpc.changeScopeRouter.setPendingFeedback.useMutation({ onSuccess: refetchChanges });
  const pendingFeedbackQueue = useRef<Promise<unknown>>(Promise.resolve());
  const displayChangesPanel = renderChangesPanel && (changesLoading || Boolean(scopeId) || Boolean(lineage) || Boolean(changesError));

  useEffect(() => {
    const media = window.matchMedia(CHANGES_PANEL_COMPACT_QUERY);
    const update = () => setIsCompactViewport(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!displayChangesPanel || !isCompactViewport) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setChatChangesPanelHidden(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [displayChangesPanel, isCompactViewport, setChatChangesPanelHidden]);

  const updatePendingFeedback = useCallback(
    (pending: boolean) => {
      if (!scopeId && !lineage) return Promise.resolve();
      pendingFeedbackQueue.current = pendingFeedbackQueue.current
        .catch(() => undefined)
        .then(() =>
          scopeId ? setScopePendingFeedback.mutateAsync({ scopeId, pending }) : setPendingFeedback.mutateAsync({ lineageId: lineage?.id as string, pending }),
        );
      return pendingFeedbackQueue.current;
    },
    [lineage, scopeId, setPendingFeedback, setScopePendingFeedback],
  );

  const handleAddComment = useCallback(
    (key: CommentKey, text: string, context: ReviewCommentContext) => {
      if (!revisionId || !diffVersion || (scopeId && (!snapshotId || changeVersion == null))) {
        onToastError('A revisão ainda não está disponível. Aguarde a atualização das alterações.');
        return;
      }
      const attachment: ReviewCommentAttachment = {
        kind: 'review-comment',
        id: `review:${revisionId}:${key}`,
        ...context,
        comment: text,
        revisionId,
        diffVersion,
        ...(scopeId && snapshotId && changeVersion != null ? { scopeId, snapshotId, changeVersion } : {}),
      };
      onDraftAttachmentsChange([...draftAttachments.filter((item) => item.id !== attachment.id), attachment]);
      updatePendingFeedback(true);
    },
    [changeVersion, diffVersion, draftAttachments, onDraftAttachmentsChange, onToastError, revisionId, scopeId, snapshotId, updatePendingFeedback],
  );

  const handleRemoveComment = useCallback(
    (key: CommentKey) => {
      const next = draftAttachments.filter((item) => !isReviewCommentAttachment(item) || makeCommentKey(item) !== key);
      onDraftAttachmentsChange(next);
      updatePendingFeedback(next.some(isReviewCommentAttachment));
    },
    [draftAttachments, onDraftAttachmentsChange, updatePendingFeedback],
  );

  // ─── Resize Logic ─────────────────────────────────────────────────
  const [panelWidth, setPanelWidth] = useState(() => panelSizes.chatChangesSide ?? CHANGES_PANEL_DEFAULT_WIDTH);
  const dragging = useRef(false);
  const startX = useRef(0);
  const startWidth = useRef(CHANGES_PANEL_DEFAULT_WIDTH);

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      dragging.current = true;
      startX.current = e.clientX;
      startWidth.current = panelWidth;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    [panelWidth],
  );

  const handlePointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const delta = startX.current - e.clientX;
    setPanelWidth(clampPanelWidth(startWidth.current + delta));
  }, []);

  const handlePointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!dragging.current) return;
      dragging.current = false;
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      const finalWidth = clampPanelWidth(panelWidth);
      setPanelSize('chatChangesSide', finalWidth);
    },
    [panelWidth, setPanelSize],
  );

  const handleSeparatorKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const step = e.shiftKey ? 50 : 10;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const delta = e.key === 'ArrowRight' ? -step : step;
        const next = clampPanelWidth(panelWidth + delta);
        setPanelWidth(next);
        setPanelSize('chatChangesSide', next);
      }
    },
    [panelWidth, setPanelSize],
  );

  // ─── Render ────────────────────────────────────────────────────────
  const chatContent = (
    <div style={chatColumnStyle}>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', position: 'relative' }}>
        <MessagesList
          conversation={
            {
              id: conversation.id,
              title: conversation.title,
              kind: conversation.kind,
              surface: conversation.surface,
              targetId: conversationTargetId,
              targetName: resolvedTargetName,
              pinned: conversation.pinned,
              createdAt: conversation.createdAt,
              updatedAt: conversation.updatedAt,
              messages,
            } as unknown as ConversationResponse
          }
          streaming={streaming}
        />

        {error && (
          <div className="px-5 py-1.5 text-[11.5px] text-err text-center" role="alert">
            {error.message}
          </div>
        )}

        <ChatComposer
          value={draftValue}
          onValueChange={onDraftValueChange}
          attachments={draftAttachments}
          onAttachmentsChange={onDraftAttachmentsChange}
          onAttachmentOpen={(attachment) => {
            if (isReviewCommentAttachment(attachment)) {
              const key = makeCommentKey(attachment);
              setFocusedCommentKey(null);
              window.requestAnimationFrame(() => setFocusedCommentKey(key));
            }
          }}
          onSend={async (text, attachments) => {
            const uploaded = await uploadAttachments(attachments, onToastError);
            if (attachments.length > 0 && uploaded.length === 0 && text.trim().length === 0) {
              return;
            }
            if (uploaded.length < attachments.length) {
              onToastInfo(`${attachments.length - uploaded.length} anexo(s) com falha no upload`);
            }
            if (selectedAssistant && conversation.targetId !== selectedAssistant.id) {
              await updateConversation.mutateAsync({
                id: conversation.id,
                targetId: selectedAssistant.id,
                targetName: selectedAssistant.name,
              });
            }
            await send(text, uploaded.length > 0 ? uploaded : undefined);
            if (attachments.some(isReviewCommentAttachment)) await updatePendingFeedback(false);
            onClearDraft();
          }}
          disabled={isLoading || streaming !== null}
          projectId={projectScope?.projectId ?? null}
          conversationId={conversation.id}
          fileCandidates={promptFileCandidates}
          agents={agents}
          selectedAgentId={selectedAgentId}
          onAgentChange={(agentId) => void handleComposerAgentChange(agentId)}
          acpProvider={acpProvider}
          acpAgentId={warmAgentId}
          acpDiscovery={acpWarm.discovery}
          acpWarmStatus={streaming ? 'busy' : acpWarm.status}
          onAcpRefresh={acpWarm.refresh}
        />

        {debugOpen && projectId && (
          <div style={activityOverlayStyle}>
            <ConversationActivity projectId={projectId} conversationId={conversation.id} messages={messages} overlay onClose={onDebugClose} />
          </div>
        )}
      </div>
    </div>
  );

  if (!displayChangesPanel) {
    return (
      <div className={paneChromeClassName} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, position: 'relative' }}>
        {chatContent}
      </div>
    );
  }

  if (isCompactViewport) {
    return (
      <div className={paneChromeClassName} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, position: 'relative' }}>
        {chatContent}
        <button
          type="button"
          aria-label="Fechar painel de alterações"
          onClick={() => setChatChangesPanelHidden(true)}
          style={{ position: 'absolute', inset: 0, border: 0, background: 'color-mix(in oklab, var(--lk-bg) 45%, transparent)', zIndex: 20 }}
        />
        <aside
          role="dialog"
          aria-modal="true"
          aria-label="Alterações da conversa"
          style={{
            position: 'absolute',
            inset: '0 0 0 auto',
            width: 'min(90vw, 440px)',
            minWidth: 0,
            zIndex: 21,
            background: 'var(--lk-bg)',
            boxShadow: '-12px 0 30px color-mix(in oklab, var(--lk-fg) 18%, transparent)',
          }}
        >
          <button
            type="button"
            aria-label="Fechar alterações"
            onClick={() => setChatChangesPanelHidden(true)}
            style={{
              position: 'absolute',
              top: 7,
              right: 8,
              zIndex: 2,
              width: 32,
              height: 32,
              borderRadius: 6,
              border: '1px solid var(--lk-border)',
              background: 'var(--lk-panel)',
              color: 'var(--lk-fg)',
              cursor: 'pointer',
            }}
          >
            ×
          </button>
          <ChangesPanel
            changes={changes}
            isLoading={changesLoading}
            error={changesError}
            comments={comments}
            onAddComment={handleAddComment}
            onRemoveComment={handleRemoveComment}
            focusedCommentKey={focusedCommentKey}
            freshness={freshness}
            repositoryIssues={repositories.filter(
              (repository): repository is typeof repository & { freshness: 'stale' | 'failed' } =>
                repository.freshness === 'stale' || repository.freshness === 'failed',
            )}
            promotion={promotion}
            readOnly={changesReadOnly}
          />
        </aside>
      </div>
    );
  }

  return (
    <div className={paneChromeClassName} style={{ display: 'flex', flexDirection: 'row', height: '100%', minHeight: 0, position: 'relative' }}>
      <div style={splitContainerStyle}>
        {chatContent}
        {/* biome-ignore lint/a11y/useSemanticElements: separator role is semantically correct for a resize handle */}
        <div
          style={resizeHandleStyle}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onKeyDown={handleSeparatorKeyDown}
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-valuenow={panelWidth}
          aria-valuemin={CHANGES_PANEL_MIN_WIDTH}
          aria-label="Redimensionar painel de alterações"
        >
          <div style={resizeHandleBarStyle} />
        </div>
        <div style={{ width: panelWidth, flexShrink: 0, minWidth: 0, minHeight: 0 }}>
          <ChangesPanel
            changes={changes}
            isLoading={changesLoading}
            error={changesError}
            comments={comments}
            onAddComment={handleAddComment}
            onRemoveComment={handleRemoveComment}
            focusedCommentKey={focusedCommentKey}
            freshness={freshness}
            repositoryIssues={repositories.filter(
              (repository): repository is typeof repository & { freshness: 'stale' | 'failed' } =>
                repository.freshness === 'stale' || repository.freshness === 'failed',
            )}
            promotion={promotion}
            readOnly={changesReadOnly}
          />
        </div>
      </div>
    </div>
  );
}

interface EmptyStateProps {
  onSend: (text: string, attachments: ChatComposerAttachment[], target?: AgentAgencyPickerValue | null) => void | Promise<void>;
  agents: ChatAgent[];
  selectedAgentId: string | null;
  onSelectedAgentChange: (agentId: string) => void;
  allowedAgentIds?: string[];
  draftValue: string;
  onDraftValueChange: (value: string) => void;
  draftAttachments: ChatComposerAttachment[];
  onDraftAttachmentsChange: (attachments: ChatComposerAttachment[]) => void;
  projectScope?: ProjectScope | null;
}

/** EmptyState — nova conversa com agente. Tasks de agência ficam na aba Agências. */
function EmptyState({
  onSend,
  agents,
  selectedAgentId,
  onSelectedAgentChange,
  allowedAgentIds,
  draftValue,
  onDraftValueChange,
  draftAttachments,
  onDraftAttachmentsChange,
  projectScope = null,
}: EmptyStateProps) {
  const allowedAgents = useMemo(() => (allowedAgentIds ? agents.filter((agent) => allowedAgentIds.includes(agent.id)) : agents), [agents, allowedAgentIds]);
  const selectedAgent = selectedAgentId ?? allowedAgents[0]?.id ?? null;
  const target: AgentAgencyPickerValue | null = selectedAgent ? { kind: 'agent', id: selectedAgent } : null;
  const resolvedAgent = useMemo(() => (selectedAgent ? (agents.find((a) => a.id === selectedAgent) ?? null) : null), [agents, selectedAgent]);
  const acpProvider = resolvedAgent?.acpProvider ?? null;

  // Temporary conversationId for the warm session — released automatically when EmptyState unmounts.
  const draftConversationId = useMemo(() => crypto.randomUUID(), []);
  const acpWarm = useAcpWarmSession({
    projectId: projectScope?.projectId ?? null,
    conversationId: draftConversationId,
    agentId: selectedAgent,
    workspaceCwd: projectScope?.project?.localFolderPath ?? undefined,
    enabled: Boolean(acpProvider && selectedAgent && projectScope?.projectId),
  });

  return (
    <div className={paneChromeClassName} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, position: 'relative' }}>
      <div
        className={emptyStateClassName}
        style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
      >
        <img src={lilkaLogo} alt="Lilka" style={{ width: 72, height: 72, borderRadius: 16, boxShadow: 'var(--lk-sh-2)', opacity: 0.9 }} />
      </div>

      <ChatComposer
        value={draftValue}
        onValueChange={onDraftValueChange}
        attachments={draftAttachments}
        onAttachmentsChange={onDraftAttachmentsChange}
        onSend={async (text, attachments) => {
          if (!target) return;
          await onSend(text, attachments, target);
        }}
        placeholder={target ? 'Pergunte algo… · Enter para enviar' : 'Escolha um agente para começar'}
        disabled={!target}
        agents={allowedAgents}
        selectedAgentId={selectedAgent}
        onAgentChange={onSelectedAgentChange}
        acpProvider={acpProvider}
        acpAgentId={selectedAgent}
        acpDiscovery={acpWarm.discovery}
        acpWarmStatus={acpWarm.status}
        onAcpRefresh={acpWarm.refresh}
        projectId={projectScope?.projectId ?? null}
      />
    </div>
  );
}

import { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { AgentAgencyPickerValue } from '@/client/lilka/components/molecules/AgentAgencyPicker';
import { findDefaultChatAgent, isBuiltInChatAgent } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { GlobalWorkspaceNotice } from '@/client/lilka/components/molecules/GlobalWorkspaceNotice';
import { messageContentToText } from '@/client/lilka/components/molecules/MessageContent';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { type TaskLike, taskLabel } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { ProjectScope } from '@/client/lilka/features/projects/types';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';
import { useRootPromptFileCandidates } from '@/client/lilka/features/workspace-files';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { trpc } from '@/client/lilka/service';
import type { ConversationListItemResponse, ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { CHAT_CONTENT_MAX_WIDTH } from './chatLayout';
import { type ChatAction, ChatActionsMenu } from './components/ChatActionsMenu';
import { ChatComposer, type ChatComposerAttachment } from './components/ChatComposer';
import { type ChatMode, ChatModeSelector, type ChatModeSelectorProps } from './components/ChatComposer/ChatModeSelector';
import { ChatSidebar } from './components/ChatSidebar';
import { GoalCreateForm } from './components/GoalCreateForm';
import { MessagesList } from './components/MessagesList';
import { RenameDialog } from './components/RenameDialog';
import { ShareDialog } from './components/ShareDialog';
import { pickPreferredConversation } from './conversationPresentation';
import { type PendingInitialSend, useChatShellState } from './hooks/useChatShellState';
import { uploadAttachments } from './uploadAttachments';

const rootClassName = 'flex-1 flex min-h-0 min-w-0 bg-bg';
const mainClassName = 'flex-1 flex flex-col min-w-0 min-height-0 bg-bg';
const paneChromeClassName = 'flex-1 flex flex-col min-h-0 min-w-0 relative';
const emptyStateClassName = 'flex-1 flex flex-col items-center justify-center gap-3.5 p-8';
const bottomFormDockClassName = 'w-full px-5 pb-5 pt-2 flex justify-center';
const modeSwitcherRowClassName = 'w-full px-5 pt-2 flex justify-center';
const modeSwitcherBoxStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  padding: '2px 8px',
  display: 'inline-flex',
};
const hintTextStyle: CSSProperties = { fontSize: 12.5, color: 'var(--lk-fg-3)', textAlign: 'center', padding: '8px 0' };

/**
 * ModeSwitcherRow — thin bar hosting the agent/agency/meta type dropdown
 * (`ChatModeSelector`), docked directly above the composer/form area. Used
 * by both `EmptyState` and `ActiveChatPane` so the control sits in the same
 * relative position (and behaves the same way) regardless of which pane is
 * showing (03.7-T1).
 */
function ModeSwitcherRow({ mode, onModeChange, entities, selectedEntityId, onEntityChange }: ChatModeSelectorProps) {
  return (
    <div className={modeSwitcherRowClassName}>
      <div style={{ width: '100%', maxWidth: CHAT_CONTENT_MAX_WIDTH, display: 'flex' }}>
        <div style={modeSwitcherBoxStyle}>
          <ChatModeSelector mode={mode} onModeChange={onModeChange} entities={entities} selectedEntityId={selectedEntityId} onEntityChange={onEntityChange} />
        </div>
      </div>
    </div>
  );
}

function BottomFormDock({ children }: { children: ReactNode }) {
  return (
    <div className={bottomFormDockClassName}>
      <div style={{ width: '100%', maxWidth: CHAT_CONTENT_MAX_WIDTH }}>{children}</div>
    </div>
  );
}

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

export interface ChatPageProps {
  projectScope?: ProjectScope | null;
}

export function ChatPage({ projectScope = null }: ChatPageProps) {
  const _navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [draftTarget, setDraftTarget] = useState<AgentAgencyPickerValue | null>(null);
  const [shareConversationId, setShareConversationId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ id: string; title: string } | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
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
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, {
    staleTime: CHAT_REFERENCE_DATA_STALE_TIME_MS,
    enabled: !projectScope,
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
    return (agenciesQuery.data ?? []) as ChatAgency[];
  }, [agenciesQuery.data, projectScope]);

  const scopedChatConversations = useMemo(
    () =>
      projectScopedConversations.filter(
        (conversation) => (conversation.surface ?? ConversationSurface.CHAT) === ConversationSurface.CHAT,
      ) as unknown as ClientConversationListItem[],
    [projectScopedConversations],
  );
  const typedAllConversations = (
    projectScope ? scopedChatConversations : (globalConversations as unknown as ClientConversationListItem[])
  ) as ClientConversationListItem[];
  const targetIdentity = useMemo(() => {
    const map = new Map<string, { name: string; emoji?: string | null }>();
    for (const agent of agents) map.set(`agent:${agent.id}`, { name: agent.name, emoji: agent.emoji });
    for (const agency of agencies) map.set(`agency:${agency.id}`, { name: agency.name, emoji: agency.emoji });
    return map;
  }, [agencies, agents]);

  const conversations = typedAllConversations;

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
      setDraftTarget({ kind: 'agent', id: agentId });
      setIsDraftOpen(true);
      setActiveConversationId(null);
      nextParams.delete('agent');
      changed = true;
    }
    if (agencyId) {
      setIsDraftOpen(true);
      setActiveConversationId(null);
      setDraftTarget({ kind: 'agency', id: agencyId });
      nextParams.delete('agency');
      changed = true;
    }
    if (changed) setSearchParams(nextParams, { replace: true });
  }, [searchParams, setActiveConversationId, setIsDraftOpen, setSearchParams, setSelectedAgentId]);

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

  // If the selected conversation disappears (deleted or project changed), fall back.
  useEffect(() => {
    if (isFetchingConversations) return;
    if (activeConversationId && !conversations.find((c) => c.id === activeConversationId)) {
      const preferred = pickPreferredConversation(conversations);
      if (preferred) {
        setActiveConversationId(preferred.id);
        return;
      }
      setActiveConversationId(null);
      setIsDraftOpen(true);
    }
  }, [conversations, activeConversationId, setActiveConversationId, setIsDraftOpen, isFetchingConversations]);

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

  // 03.2-T2 — agency conversations are only ever created once a real task is
  // submitted (via `AgencyTaskCreateForm`), never just by picking an agency in
  // the type dropdown. This is the single place that turns a created task
  // into a conversation, shared by `EmptyState` and `ActiveChatPane`'s
  // agency side-quest form.
  const handleAgencyTaskCreated = useCallback(
    async (agencyId: string, task: TaskLike) => {
      const selectedAgency = agencies.find((agency) => agency.id === agencyId);
      try {
        const next = await create.mutateAsync({
          kind: ConversationKind.AGENCY,
          surface: ConversationSurface.CHAT,
          targetId: agencyId,
          targetName: selectedAgency?.name ?? 'Agência',
          title: taskLabel(task, selectedAgency?.name ?? 'Agência'),
          ...(projectScope ? { projectId: projectScope.projectId } : {}),
        });
        setIsDraftOpen(false);
        setActiveConversationId(next.id);
        showSuccess('Task criada e conversa iniciada');
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Task criada, mas não foi possível abrir a conversa');
      }
    },
    [agencies, create, projectScope, setActiveConversationId, setIsDraftOpen, showError, showSuccess],
  );

  // Share/rename/delete now live on each sidebar row (03.5) so they work for
  // any conversation, not just the active one. Export/manage-agent stay in
  // the active pane's header kebab since they need data (messages / resolved
  // agent) that's only loaded for the currently open conversation.
  const handleSidebarConversationAction = useCallback(
    (conversationId: string, action: 'share' | 'rename' | 'delete') => {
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
    [activeConversationId, conversations, remove, setActiveConversationId, showError, showInfo],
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

  // Determine which sidebar to render
  const renderSidebar = () => {
    if (chatSidebarHidden) return null;
    return (
      <ChatSidebar
        conversations={conversations as unknown as ConversationListItemResponse[]}
        activeId={isDraftOpen ? null : activeConversationId}
        onSelect={handleSelectConversation}
        onNewConversation={handleStartDraft}
        onConversationAction={handleSidebarConversationAction}
        targetIdentity={targetIdentity}
      />
    );
  };

  // Determine which main pane to render
  const renderMainPane = () => {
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
          agencies={agencies}
          updateConversation={update}
          pendingInitialSend={pendingInitialSend}
          onInitialSendConsumed={handleInitialSendConsumed}
          draftValue={getDraft(active.id).text}
          onDraftValueChange={(text) => setDraft(active.id, text, getDraft(active.id).attachments)}
          draftAttachments={getDraft(active.id).attachments}
          onDraftAttachmentsChange={(attachments) => setDraft(active.id, getDraft(active.id).text, attachments)}
          onClearDraft={() => clearDraft(active.id)}
          onAgencyTaskCreated={handleAgencyTaskCreated}
          onStartAgentConversation={startAgentConversation}
          projectScope={projectScope}
        />
      );
    }

    return (
      <EmptyState
        onSend={async (text, attachments, target) => {
          await handleStartDraftSend(text, attachments, target);
          clearDraft('new');
        }}
        agents={agents}
        agencies={agencies}
        selectedAgentId={selectedAgentId}
        onSelectedAgentChange={setSelectedAgentId}
        initialTarget={draftTarget}
        allowedAgentIds={projectScope ? agents.map((agent) => agent.id) : undefined}
        allowedAgencyIds={projectScope ? projectScope.linkedAgencies.map((agency) => agency.id) : undefined}
        draftValue={getDraft('new').text}
        onDraftValueChange={(text) => setDraft('new', text, getDraft('new').attachments)}
        draftAttachments={getDraft('new').attachments}
        onDraftAttachmentsChange={(attachments) => setDraft('new', getDraft('new').text, attachments)}
        onGoalCreated={() => {
          showSuccess('Meta criada e iniciada');
          clearDraft('new');
        }}
        onGoalError={showError}
        onAgencyTaskCreated={handleAgencyTaskCreated}
        onAgencyTaskError={showError}
      />
    );
  };

  const mainColumnClassName = projectScope ? mainClassName : `${mainClassName} flex flex-col min-h-0`;

  return (
    <div className={rootClassName}>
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
    </div>
  );
}

interface ActiveChatPaneProps {
  conversation: ClientConversationListItem;
  onToastInfo: (message: string) => void;
  onToastError: (message: string) => void;
  onToastSuccess: (message: string) => void;
  onManageAgent: (agentId: string) => void;
  selectedAgentId: string | null;
  onSelectedAgentChange: (agentId: string) => void;
  agents: ChatAgent[];
  agencies: ChatAgency[];
  /** Lifted to `ChatPage` so rename (from any sidebar row, or export snapshots) share one mutation instance. */
  updateConversation: ReturnType<typeof useConversations>['update'];
  pendingInitialSend: PendingInitialSend | null;
  onInitialSendConsumed: (conversationId: string) => void;
  draftValue: string;
  onDraftValueChange: (value: string) => void;
  draftAttachments: ChatComposerAttachment[];
  onDraftAttachmentsChange: (attachments: ChatComposerAttachment[]) => void;
  onClearDraft: () => void;
  /** 03.7 — lets the type dropdown start an agency task from any open conversation, not just the empty state. */
  onAgencyTaskCreated: (agencyId: string, task: TaskLike) => void | Promise<void>;
  /** 03.7 — lets the type dropdown start a brand-new agent conversation from any open conversation. */
  onStartAgentConversation: (agentId: string, text: string, attachments: ChatComposerAttachment[]) => void | Promise<void>;
  projectScope?: ProjectScope | null;
}

/**
 * ActiveChatPane — compact target header, message list, and composer. Agent
 * conversations stream through `useConversationStream`; agency conversations
 * expose task creation instead of accepting direct messages.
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
  agencies,
  updateConversation,
  pendingInitialSend,
  onInitialSendConsumed,
  draftValue,
  onDraftValueChange,
  draftAttachments,
  onDraftAttachmentsChange,
  onClearDraft,
  onAgencyTaskCreated,
  onStartAgentConversation,
  projectScope = null,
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
  const { messages, streaming, send, error, isLoading } = useConversationStream({
    conversationId: conversation.id,
    agentId: conversation.kind === ConversationKind.AGENT ? selectedAssistant?.id : conversationTargetId,
    taskId,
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

  const agencySteps = useMemo(() => {
    if (conversation.kind !== ConversationKind.AGENCY) return undefined;
    if (!agency?.steps || agency.steps.length === 0) return undefined;
    return agency.steps.map((s) => s.agent?.name ?? s.name);
  }, [conversation.kind, agency]);

  // 03.7 — the type dropdown lets any open conversation start a side-quest
  // (agent/agency/meta) without leaving the pane. Defaults to the
  // conversation's own kind so the default render is exactly the pre-existing
  // composer; only diverges once the user actively switches mode or entity.
  const [composerMode, setComposerMode] = useState<ChatMode>(conversation.kind === ConversationKind.AGENCY ? 'agency' : 'agent');
  const [quickAgencyId, setQuickAgencyId] = useState<string | null>(conversation.kind === ConversationKind.AGENCY ? (conversationTargetId ?? null) : null);
  const [quickAgentId, setQuickAgentId] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: must reset on every conversation switch, even when kind/targetId happen to match the previous conversation (e.g. two agent conversations with the same agent).
  useEffect(() => {
    setComposerMode(conversation.kind === ConversationKind.AGENCY ? 'agency' : 'agent');
    setQuickAgencyId(conversation.kind === ConversationKind.AGENCY ? (conversationTargetId ?? null) : null);
    setQuickAgentId(null);
  }, [conversation.id, conversation.kind, conversationTargetId]);

  const handleQuickAgencyTaskCreated = (task: TaskLike) => {
    const isSameAgencyConversation = conversation.kind === ConversationKind.AGENCY && quickAgencyId === conversationTargetId;
    if (isSameAgencyConversation) {
      onToastSuccess('Task criada');
      return;
    }
    if (quickAgencyId) void onAgencyTaskCreated(quickAgencyId, task);
  };

  const handleQuickAgentEntityChange = (id: string) => {
    setQuickAgentId(id);
  };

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

  const handleMenuAction = (action: ChatAction) => {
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
  };

  return (
    <div className={paneChromeClassName} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, position: 'relative' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: 8,
          minHeight: 40,
          padding: '4px 12px',
          flexShrink: 0,
        }}
      >
        <ChatActionsMenu onAction={handleMenuAction} canManageAgent={canManageAgent} />
      </div>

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
        agencySteps={agencySteps}
      />

      {error && (
        <div className="px-5 py-1.5 text-[11.5px] text-err text-center" role="alert">
          {error.message}
        </div>
      )}

      <ModeSwitcherRow
        mode={composerMode}
        onModeChange={setComposerMode}
        entities={composerMode === 'agency' ? agencies : composerMode === 'agent' && conversation.kind !== ConversationKind.AGENT ? agents : []}
        selectedEntityId={composerMode === 'agency' ? quickAgencyId : composerMode === 'agent' ? quickAgentId : null}
        onEntityChange={composerMode === 'agency' ? setQuickAgencyId : handleQuickAgentEntityChange}
      />

      {composerMode === 'meta' ? (
        <BottomFormDock>
          <GoalCreateForm conversationId={conversation.id} onCreated={() => onToastSuccess('Meta criada e iniciada')} onError={onToastError} />
        </BottomFormDock>
      ) : composerMode === 'agency' ? (
        <BottomFormDock>
          {quickAgencyId ? (
            <AgencyTaskCreateForm
              key={quickAgencyId}
              agencyId={quickAgencyId}
              disabled={isLoading || streaming !== null}
              compact
              onCreated={handleQuickAgencyTaskCreated}
              onError={onToastError}
            />
          ) : (
            <p style={hintTextStyle}>Escolha uma agência acima para criar uma task.</p>
          )}
        </BottomFormDock>
      ) : conversation.kind === ConversationKind.AGENT ? (
        <ChatComposer
          value={draftValue}
          onValueChange={onDraftValueChange}
          attachments={draftAttachments}
          onAttachmentsChange={onDraftAttachmentsChange}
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
            onClearDraft();
          }}
          disabled={isLoading || streaming !== null}
          fileCandidates={promptFileCandidates}
          agents={agents}
          selectedAgentId={selectedAgentId}
          onAgentChange={(agentId) => void handleComposerAgentChange(agentId)}
          agentPickerLabel="Responder com"
        />
      ) : (
        // Side-quest: "agent" mode picked while viewing a non-agent conversation.
        // The conversation's `kind` can't be repurposed, so this starts a brand
        // new agent conversation instead of hijacking the one that's open.
        <ChatComposer
          key="quick-agent-composer"
          onSend={async (text, attachments) => {
            if (!quickAgentId) {
              onToastError('Escolha um agente para iniciar');
              return;
            }
            await onStartAgentConversation(quickAgentId, text, attachments);
          }}
          placeholder={quickAgentId ? 'Pergunte algo… · Enter para enviar' : 'Escolha um agente acima para começar'}
          disabled={!quickAgentId}
        />
      )}
    </div>
  );
}

interface EmptyStateProps {
  onSend: (text: string, attachments: ChatComposerAttachment[], target?: AgentAgencyPickerValue | null) => void | Promise<void>;
  agents: ChatAgent[];
  agencies: ChatAgency[];
  selectedAgentId: string | null;
  onSelectedAgentChange: (agentId: string) => void;
  initialTarget?: AgentAgencyPickerValue | null;
  allowedAgentIds?: string[];
  allowedAgencyIds?: string[];
  draftValue: string;
  onDraftValueChange: (value: string) => void;
  draftAttachments: ChatComposerAttachment[];
  onDraftAttachmentsChange: (attachments: ChatComposerAttachment[]) => void;
  onGoalCreated: () => void;
  onGoalError: (message: string) => void;
  /** 03.7/03.2-T2 — agency conversations are only created once a task is actually submitted. */
  onAgencyTaskCreated: (agencyId: string, task: TaskLike) => void | Promise<void>;
  onAgencyTaskError: (message: string) => void;
}

/**
 * EmptyState — centered "new conversation" experience. The type dropdown
 * (agent / agency / meta) fully swaps the rendered form (03.7): `agent` keeps
 * the standard composer, `agency` renders `AgencyTaskCreateForm` (a
 * conversation is only created once a real task is submitted — 03.2-T2),
 * and `meta` renders `GoalCreateForm`.
 */
function EmptyState({
  onSend,
  agents,
  agencies,
  selectedAgentId,
  onSelectedAgentChange,
  initialTarget = null,
  allowedAgentIds,
  allowedAgencyIds,
  draftValue,
  onDraftValueChange,
  draftAttachments,
  onDraftAttachmentsChange,
  onGoalCreated,
  onGoalError,
  onAgencyTaskCreated,
  onAgencyTaskError,
}: EmptyStateProps) {
  const [mode, setMode] = useState<ChatMode>(initialTarget?.kind === 'agency' ? 'agency' : 'agent');
  const [agentId, setAgentId] = useState<string | null>(initialTarget?.kind === 'agent' ? initialTarget.id : selectedAgentId);
  const [agencyId, setAgencyId] = useState<string | null>(initialTarget?.kind === 'agency' ? initialTarget.id : null);

  useEffect(() => {
    if (!initialTarget) return;
    if (initialTarget.kind === 'agent') {
      setMode('agent');
      setAgentId(initialTarget.id);
    } else {
      setMode('agency');
      setAgencyId(initialTarget.id);
    }
  }, [initialTarget]);

  useEffect(() => {
    if (mode === 'agent' && !agentId && selectedAgentId) setAgentId(selectedAgentId);
  }, [mode, agentId, selectedAgentId]);

  const allowedAgents = useMemo(() => (allowedAgentIds ? agents.filter((agent) => allowedAgentIds.includes(agent.id)) : agents), [agents, allowedAgentIds]);
  const allowedAgencies = useMemo(
    () => (allowedAgencyIds ? agencies.filter((agency) => allowedAgencyIds.includes(agency.id)) : agencies),
    [agencies, allowedAgencyIds],
  );

  const entities = mode === 'agency' ? allowedAgencies : mode === 'agent' ? allowedAgents : [];
  const selectedEntityId = mode === 'agency' ? agencyId : mode === 'agent' ? agentId : null;

  const handleEntityChange = (id: string) => {
    if (mode === 'agency') {
      setAgencyId(id);
    } else {
      setAgentId(id);
      onSelectedAgentChange(id);
    }
  };

  const target: AgentAgencyPickerValue | null = mode === 'agent' ? (agentId ? { kind: 'agent', id: agentId } : null) : null;

  const handleAgencyTaskCreated = (task: TaskLike) => {
    if (!agencyId) return;
    void onAgencyTaskCreated(agencyId, task);
  };

  return (
    <div className={paneChromeClassName} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, position: 'relative' }}>
      <div
        className={emptyStateClassName}
        style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
      >
        <span style={{ fontSize: 15, fontWeight: 650, color: 'var(--lk-fg)' }}>Nova conversa</span>
      </div>

      <ModeSwitcherRow mode={mode} onModeChange={setMode} entities={entities} selectedEntityId={selectedEntityId} onEntityChange={handleEntityChange} />

      {mode === 'meta' ? (
        <BottomFormDock>
          <GoalCreateForm conversationId="new" onCreated={() => onGoalCreated()} onError={onGoalError} />
        </BottomFormDock>
      ) : mode === 'agency' ? (
        <BottomFormDock>
          {agencyId ? (
            <AgencyTaskCreateForm key={agencyId} agencyId={agencyId} compact onCreated={handleAgencyTaskCreated} onError={onAgencyTaskError} />
          ) : (
            <p style={hintTextStyle}>Escolha uma agência acima para criar a primeira task.</p>
          )}
        </BottomFormDock>
      ) : (
        <ChatComposer
          value={draftValue}
          onValueChange={onDraftValueChange}
          attachments={draftAttachments}
          onAttachmentsChange={onDraftAttachmentsChange}
          onSend={async (text, attachments) => {
            if (!target) return;
            await onSend(text, attachments, target);
          }}
          placeholder={target ? 'Pergunte algo… · Enter para enviar' : 'Escolha um agente acima para começar'}
          disabled={!target}
        />
      )}
    </div>
  );
}

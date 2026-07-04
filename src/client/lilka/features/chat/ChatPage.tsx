import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentAgencyPicker, type AgentAgencyPickerValue } from '@/client/lilka/components/molecules/AgentAgencyPicker';
import { findDefaultChatAgent, isBuiltInChatAgent } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { GlobalWorkspaceNotice } from '@/client/lilka/components/molecules/GlobalWorkspaceNotice';
import { messageContentToText } from '@/client/lilka/components/molecules/MessageContent';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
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
import { ChatSidebar } from './components/ChatSidebar';
import { MessagesList } from './components/MessagesList';
import { RenameDialog } from './components/RenameDialog';
import { ShareDialog } from './components/ShareDialog';
import { type PendingInitialSend, useChatShellState } from './hooks/useChatShellState';
import { uploadAttachments } from './uploadAttachments';

const rootClassName = 'flex-1 flex min-h-0 min-w-0 bg-bg';
const mainClassName = 'flex-1 flex flex-col min-w-0 min-height-0 bg-bg';
const paneChromeClassName = 'flex-1 flex flex-col min-h-0 min-w-0 relative';
const floatingControlClassName = 'absolute top-[10px] z-20';
const emptyStateClassName = 'flex-1 flex flex-col items-center justify-center gap-3.5 p-8';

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
  const {
    activeConversationId,
    setActiveConversationId,
    isDraftOpen,
    setIsDraftOpen,
    selectedAgentId,
    setSelectedAgentId,
    pendingInitialSend,
    setPendingInitialSend,
    handleStartDraft,
    handleInitialSendConsumed,
    handleSelectConversation,
    handleManageAgent,
    getDraft,
    setDraft,
    clearDraft,
  } = useChatShellState();
  const { conversations: globalConversations, create, isFetching: isFetchingGlobal } = useConversations({ surface: 'chat' });
  const { conversations: projectScopedConversations, isFetching: isFetchingProject } = useProjectConversations(projectScope?.projectId);
  const isFetchingConversations = projectScope ? isFetchingProject : isFetchingGlobal;
  const { sidebarCollapsed, setSidebarCollapsed } = useWorkspaceChrome();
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

  // Auto-select most recent conversation on first load.
  useEffect(() => {
    if (!activeConversationId && !isDraftOpen && conversations.length > 0) {
      setActiveConversationId(conversations[0]?.id ?? null);
    }
  }, [conversations, activeConversationId, isDraftOpen, setActiveConversationId]);

  // If the selected conversation disappears (deleted or project changed), fall back.
  useEffect(() => {
    if (isFetchingConversations) return;
    if (activeConversationId && !conversations.find((c) => c.id === activeConversationId)) {
      setActiveConversationId(conversations[0]?.id ?? null);
    }
  }, [conversations, activeConversationId, setActiveConversationId, isFetchingConversations]);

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

  const handleStartDraftSend = useCallback(
    async (text: string, attachments: ChatComposerAttachment[], target?: AgentAgencyPickerValue | null) => {
      if (target?.kind === 'agency') {
        const selectedAgency = agencies.find((agency) => agency.id === target.id);
        if (!selectedAgency) {
          showError('Agência selecionada não está disponível');
          return;
        }

        const next = await create.mutateAsync({
          kind: ConversationKind.AGENCY,
          surface: ConversationSurface.CHAT,
          targetId: selectedAgency.id,
          targetName: selectedAgency.name,
          title: titleFromPrompt(text, attachments),
          ...(projectScope ? { projectId: projectScope.projectId } : {}),
        });
        if (text.trim().length > 0 || attachments.length > 0) {
          showInfo('Conversa com agência criada. Use a área de task para enviar o trabalho.');
        }
        setIsDraftOpen(false);
        setActiveConversationId(next.id);
        return;
      }

      const selectedAgent =
        target?.kind === 'agent'
          ? (agents.find((agent) => agent.id === target.id) ?? null)
          : (agents.find((agent) => agent.id === selectedAgentId) ?? defaultAgent ?? agents[0] ?? null);
      if (!selectedAgent) {
        showError('Nenhum agente está disponível para iniciar a conversa');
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
    [
      agencies,
      agents,
      create,
      defaultAgent,
      projectScope,
      selectedAgentId,
      setActiveConversationId,
      setIsDraftOpen,
      setPendingInitialSend,
      showError,
      showInfo,
    ],
  );

  // Determine which sidebar to render
  const renderSidebar = () => {
    return (
      <ChatSidebar
        conversations={conversations as unknown as ConversationListItemResponse[]}
        activeId={isDraftOpen ? null : activeConversationId}
        onSelect={handleSelectConversation}
        onNewChat={handleStartDraft}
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
          isSidebarCollapsed={sidebarCollapsed}
          onExpandSidebar={() => setSidebarCollapsed(false)}
          onConversationDeleted={() => setActiveConversationId(null)}
          onToastInfo={showInfo}
          onToastError={showError}
          onToastSuccess={showSuccess}
          onManageAgent={handleManageAgent}
          selectedAgentId={selectedAgentId}
          onSelectedAgentChange={setSelectedAgentId}
          agents={agents}
          pendingInitialSend={pendingInitialSend}
          onInitialSendConsumed={handleInitialSendConsumed}
          draftValue={getDraft(active.id).text}
          onDraftValueChange={(text) => setDraft(active.id, text, getDraft(active.id).attachments)}
          draftAttachments={getDraft(active.id).attachments}
          onDraftAttachmentsChange={(attachments) => setDraft(active.id, getDraft(active.id).text, attachments)}
          onClearDraft={() => clearDraft(active.id)}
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
        isSidebarCollapsed={sidebarCollapsed}
        onExpandSidebar={() => setSidebarCollapsed(false)}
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
  selectedAgentId: string | null;
  onSelectedAgentChange: (agentId: string) => void;
  agents: ChatAgent[];
  pendingInitialSend: PendingInitialSend | null;
  onInitialSendConsumed: (conversationId: string) => void;
  draftValue: string;
  onDraftValueChange: (value: string) => void;
  draftAttachments: ChatComposerAttachment[];
  onDraftAttachmentsChange: (attachments: ChatComposerAttachment[]) => void;
  onClearDraft: () => void;
  projectScope?: ProjectScope | null;
}

/**
 * ActiveChatPane — compact target header, message list, and composer. Agent
 * conversations stream through `useConversationStream`; agency conversations
 * expose task creation instead of accepting direct messages.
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
  selectedAgentId,
  onSelectedAgentChange,
  agents,
  pendingInitialSend,
  onInitialSendConsumed,
  draftValue,
  onDraftValueChange,
  draftAttachments,
  onDraftAttachmentsChange,
  onClearDraft,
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

  const [shareOpen, setShareOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  const { update, remove } = useConversations({ surface: 'chat' });

  const handleComposerAgentChange = useCallback(
    async (agentId: string) => {
      onSelectedAgentChange(agentId);
      if (conversation.kind !== ConversationKind.AGENT || conversationTargetId === agentId) return;

      const nextAgent = agents.find((item) => item.id === agentId);
      if (!nextAgent) {
        onToastError('Agente selecionado não está disponível');
        return;
      }

      await update.mutateAsync({ id: conversation.id, targetId: nextAgent.id, targetName: nextAgent.name });
      onToastSuccess('Agente da conversa atualizado');
    },
    [agents, conversation.id, conversation.kind, conversationTargetId, onSelectedAgentChange, onToastError, onToastSuccess, update],
  );

  useEffect(() => {
    if (!pendingInitialSend || pendingInitialSend.conversationId !== conversation.id || streaming || isLoading) return;
    onInitialSendConsumed(conversation.id);
    void send(pendingInitialSend.text, pendingInitialSend.attachments);
  }, [conversation.id, isLoading, onInitialSendConsumed, pendingInitialSend, send, streaming]);

  const handleMenuAction = (action: ChatAction) => {
    if (action === 'share') {
      setShareOpen(true);
      return;
    }
    if (action === 'manage-agent') {
      if (conversationTargetId) onManageAgent(conversationTargetId);
      return;
    }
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
    <div className={paneChromeClassName} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, position: 'relative' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: 52,
          height: 52,
          padding: '0 16px',
          borderBottom: '1px solid var(--lk-border)',
          background: 'var(--lk-panel)',
          zIndex: 30,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
          {isSidebarCollapsed && (
            <Button variant="ghost" size="sm" iconOnly onClick={onExpandSidebar} aria-label="Abrir lista">
              <Icon name="Menu" size="sm" />
            </Button>
          )}
          <span style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {conversation.title}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <MemoriesBadge
            conversationId={conversation.id}
            kind={conversation.kind}
            targetId={conversationTargetId}
            projectId={projectScope?.projectId}
            agentId={selectedAssistant?.id}
          />
          <ChatActionsMenu onAction={handleMenuAction} canManageAgent={canManageAgent} />
        </div>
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

      {conversation.kind === ConversationKind.AGENCY ? (
        <AgencyTaskComposer
          agencyId={conversation.targetId ?? ''}
          disabled={isLoading || streaming !== null}
          onCreated={() => onToastSuccess('Task criada')}
          onError={onToastError}
        />
      ) : (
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
              await update.mutateAsync({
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
    </div>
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
    <div className="w-full px-5 pb-5 pt-3 flex justify-center">
      <div style={{ width: '100%', maxWidth: CHAT_CONTENT_MAX_WIDTH }}>
        <AgencyTaskCreateForm agencyId={agencyId} disabled={disabled} compact onCreated={() => onCreated()} onError={onError} />
      </div>
    </div>
  );
}

interface EmptyStateProps {
  onSend: (text: string, attachments: ChatComposerAttachment[], target?: AgentAgencyPickerValue | null) => void | Promise<void>;
  isSidebarCollapsed: boolean;
  onExpandSidebar: () => void;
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
}

function EmptyState({
  onSend,
  isSidebarCollapsed,
  onExpandSidebar,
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
}: EmptyStateProps) {
  const [target, setTarget] = useState<AgentAgencyPickerValue | null>(initialTarget);
  const hasAvailableTarget = agents.length > 0 || agencies.length > 0;

  useEffect(() => {
    if (initialTarget) setTarget(initialTarget);
  }, [initialTarget]);

  const handleHeaderTargetChange = useCallback(
    (next: AgentAgencyPickerValue) => {
      setTarget(next);
      if (next.kind === 'agent') {
        onSelectedAgentChange(next.id);
      }
    },
    [onSelectedAgentChange],
  );

  return (
    <div className={paneChromeClassName} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, position: 'relative' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          minHeight: 52,
          height: 52,
          padding: '0 16px',
          borderBottom: '1px solid var(--lk-border)',
          background: 'var(--lk-panel)',
          zIndex: 30,
          flexShrink: 0,
        }}
      >
        {isSidebarCollapsed && (
          <Button variant="ghost" size="sm" iconOnly onClick={onExpandSidebar} aria-label="Abrir lista" style={{ marginRight: 10 }}>
            <Icon name="Menu" size="sm" />
          </Button>
        )}
        <span style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)' }}>
          Nova conversa
        </span>
      </div>
      <div className={emptyStateClassName} style={{ flex: 1, overflowY: 'auto' }}>
        <div className="grid grid-cols-2 gap-2 max-w-[440px] w-full">
          {[
            { icon: '📎', title: 'Multimodal', desc: 'Envie imagens, áudio e documentos junto com suas mensagens' },
            { icon: '🔧', title: 'Ferramentas', desc: 'Agentes executam código, acessam arquivos e navegam na web' },
            { icon: '🧠', title: 'Memória', desc: 'Preferências e decisões são lembradas entre conversas' },
            { icon: '🤝', title: 'Multi-agentes', desc: 'Agências orquestram equipes de agentes em pipelines' },
          ].map((cap) => (
            <div key={cap.title} className="bg-panel border border-border rounded-md p-3 flex flex-col gap-1">
              <span className="text-[20px] leading-none">{cap.icon}</span>
              <span className="text-[13px] font-bold text-fg">{cap.title}</span>
              <span className="text-xs text-fg-muted leading-tight">{cap.desc}</span>
            </div>
          ))}
        </div>
        <div className="text-[12.5px] text-fg-muted text-center max-w-[360px]">
          {hasAvailableTarget
            ? 'Escolha um agente ou agência no composer, descreva o trabalho e mantenha o histórico aqui.'
            : 'Nenhum assistente está disponível. Crie ou vincule um agente ou agência antes de iniciar.'}
        </div>
        <div className="w-[300px] max-w-[90vw]">
          <AgentAgencyPicker
            value={target}
            onChange={handleHeaderTargetChange}
            compact
            fullWidth
            allowedAgentIds={allowedAgentIds}
            allowedAgencyIds={allowedAgencyIds}
          />
        </div>
        <ChatComposer
          value={draftValue}
          onValueChange={onDraftValueChange}
          attachments={draftAttachments}
          onAttachmentsChange={onDraftAttachmentsChange}
          onSend={async (text, attachments) => {
            await onSend(text, attachments, target);
          }}
          agents={agents}
          selectedAgentId={selectedAgentId}
          onAgentChange={onSelectedAgentChange}
        />
      </div>
    </div>
  );
}

function MemoriesBadge({
  conversationId,
  kind,
  targetId,
  projectId,
  agentId,
}: {
  conversationId: string;
  kind?: string;
  targetId?: string;
  projectId?: string;
  agentId?: string;
}) {
  const agencyId = kind === ConversationKind.AGENCY ? targetId : undefined;
  const resolvedAgentId = kind === ConversationKind.AGENT ? targetId : agentId;
  const contextQuery = trpc.memoryRouter.buildMemoryContext.useQuery(
    {
      projectId: projectId ?? null,
      agencyId: agencyId ?? null,
      agentId: resolvedAgentId ?? null,
      query: '',
    },
    { enabled: !!conversationId, staleTime: CHAT_REFERENCE_DATA_STALE_TIME_MS },
  );
  const hasMemory = Boolean(contextQuery.data?.context?.trim());

  if (!hasMemory) return null;

  return (
    <span className="text-[11px] text-fg-muted inline-flex items-center gap-[3px] ml-2" title="MemPalace injetado nesta conversa">
      🧠 MemPalace
    </span>
  );
}

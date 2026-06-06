import { type CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConversationKindBadge } from '@/client/lilka/components/atoms/ConversationKindBadge';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentAgencyPicker, type AgentAgencyPickerValue } from '@/client/lilka/components/molecules/AgentAgencyPicker';
import {
  displayChatAgentName,
  findDefaultChatAgent,
  isBuiltInChatAgent,
} from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { messageContentToText } from '@/client/lilka/components/molecules/MessageContent';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';
import { useRootPromptFileCandidates } from '@/client/lilka/features/workspace-files';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { trpc } from '@/client/lilka/service';
import type { ConversationListItemResponse, ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { type ChatAction, ChatActionsMenu } from './components/ChatActionsMenu';
import { ChatComposer, type ChatComposerAttachment } from './components/ChatComposer';
import { ChatSidebar } from './components/ChatSidebar';
import { MessagesList } from './components/MessagesList';
import { RenameDialog } from './components/RenameDialog';
import { ShareDialog } from './components/ShareDialog';
import { type PendingInitialSend, useChatShellState } from './hooks/useChatShellState';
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
  flexWrap: 'wrap',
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
    selectedAgentId,
    setSelectedAgentId,
    pendingInitialSend,
    setPendingInitialSend,
    handleStartDraft,
    handleInitialSendConsumed,
    handleSelectConversation,
  } = useChatShellState();
  const { conversations: allConversations, create } = useConversations({ surface: 'chat' });
  const { sidebarCollapsed, setSidebarCollapsed } = useWorkspaceChrome();
  const { toast, showInfo, showError, showSuccess, hideToast } = useToast();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: CHAT_REFERENCE_DATA_STALE_TIME_MS });
  const agents = useMemo(() => (agentsQuery.data ?? []) as ChatAgent[], [agentsQuery.data]);
  const defaultAgent = useMemo(() => findDefaultChatAgent(agents), [agents]);

  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: CHAT_REFERENCE_DATA_STALE_TIME_MS });
  const agencies = useMemo(() => (agenciesQuery.data ?? []) as ChatAgency[], [agenciesQuery.data]);
  const typedAllConversations = allConversations as unknown as ClientConversationListItem[];
  const targetIdentity = useMemo(() => {
    const map = new Map<string, { name: string; emoji?: string | null }>();
    for (const agent of agents) map.set(`agent:${agent.id}`, { name: agent.name, emoji: agent.emoji });
    for (const agency of agencies) map.set(`agency:${agency.id}`, { name: agency.name, emoji: agency.emoji });
    return map;
  }, [agencies, agents]);

  const conversations = typedAllConversations;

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
      });

      setPendingInitialSend({ conversationId: next.id, text, attachments: uploaded.length > 0 ? uploaded : undefined });
      setIsDraftOpen(false);
      setActiveConversationId(next.id);
    },
    [agencies, agents, create, defaultAgent, selectedAgentId, setActiveConversationId, setIsDraftOpen, setPendingInitialSend, showError, showInfo],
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
          onManageAgent={() => navigate('/agents')}
          selectedAgentId={selectedAgentId}
          onSelectedAgentChange={setSelectedAgentId}
          agents={agents}
          agencies={agencies}
          pendingInitialSend={pendingInitialSend}
          onInitialSendConsumed={handleInitialSendConsumed}
          onNewChat={handleStartDraft}
          onConversationSelected={setActiveConversationId}
        />
      );
    }

    return (
      <EmptyState
        onSend={handleStartDraftSend}
        isSidebarCollapsed={sidebarCollapsed}
        onExpandSidebar={() => setSidebarCollapsed(false)}
        defaultAgentName={defaultAgent?.name}
        agents={agents}
        selectedAgentId={selectedAgentId}
        onSelectedAgentChange={setSelectedAgentId}
      />
    );
  };

  return (
    <div style={rootStyle}>
      {renderSidebar()}
      <main style={mainStyle} aria-label="Conversa">
        <h1 className="lk-sr-only">Chat</h1>
        {renderMainPane()}
      </main>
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
  agencies: ChatAgency[];
  pendingInitialSend: PendingInitialSend | null;
  onInitialSendConsumed: (conversationId: string) => void;
  onNewChat: () => void;
  onConversationSelected: (conversationId: string) => void;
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
  agencies,
  pendingInitialSend,
  onInitialSendConsumed,
  onNewChat,
  onConversationSelected,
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
  const promptFileCandidates = useRootPromptFileCandidates('code', { includeGitIgnoredFilter: false });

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

  const { create, update, remove } = useConversations({ surface: 'chat' });

  const pickerValue = useMemo<AgentAgencyPickerValue | null>(() => {
    if (!conversationTargetId) return null;
    return {
      kind: conversation.kind === ConversationKind.AGENCY ? 'agency' : 'agent',
      id: conversationTargetId,
    };
  }, [conversation.kind, conversationTargetId]);

  const handleConversationTargetChange = useCallback(
    async (next: AgentAgencyPickerValue) => {
      if (next.kind === pickerValue?.kind && next.id === pickerValue.id) return;

      const selectedAgent = next.kind === 'agent' ? (agents.find((item) => item.id === next.id) ?? null) : null;
      const selectedAgency = next.kind === 'agency' ? (agencies.find((item) => item.id === next.id) ?? null) : null;
      const selectedName = selectedAgent?.name ?? selectedAgency?.name;

      if (!selectedName) {
        onToastError(next.kind === 'agency' ? 'Agência selecionada não está disponível' : 'Agente selecionado não está disponível');
        return;
      }

      if (next.kind === 'agent') {
        onSelectedAgentChange(next.id);
      }

      const nextKind = next.kind === 'agency' ? ConversationKind.AGENCY : ConversationKind.AGENT;
      if (nextKind === conversation.kind) {
        await update.mutateAsync({ id: conversation.id, targetId: next.id, targetName: selectedName });
        onToastSuccess(next.kind === 'agency' ? 'Agência da conversa atualizada' : 'Agente da conversa atualizado');
        return;
      }

      const created = await create.mutateAsync({
        kind: nextKind,
        surface: ConversationSurface.CHAT,
        targetId: next.id,
        targetName: selectedName,
        title: `Conversa com ${selectedName}`,
      });
      onConversationSelected(created.id);
      onToastSuccess(next.kind === 'agency' ? 'Conversa com agência criada' : 'Conversa com agente criada');
    },
    [
      agencies,
      agents,
      conversation.id,
      conversation.kind,
      create,
      onConversationSelected,
      onSelectedAgentChange,
      onToastError,
      onToastSuccess,
      pickerValue,
      update,
    ],
  );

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
    <>
      <div style={headerStyle}>
        {isSidebarCollapsed && (
          <Button variant="ghost" size="sm" iconOnly onClick={onExpandSidebar} aria-label="Abrir lista">
            <Icon name="Menu" size="sm" />
          </Button>
        )}
        <ConversationKindBadge kind={conversation.kind} />
        <div style={{ width: 300, maxWidth: '36vw', minWidth: 190 }}>
          <AgentAgencyPicker value={pickerValue} onChange={(next) => void handleConversationTargetChange(next)} compact fullWidth />
        </div>
        <span
          title={conversation.title}
          style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 60 }}
        >
          {conversation.title}
        </span>
        <div style={{ flex: 1 }} />
        <Button variant="primary" size="sm" onClick={onNewChat} style={{ minHeight: 44 }}>
          <Icon name="Plus" size="sm" /> Nova conversa
        </Button>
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
              await update.mutateAsync({
                id: conversation.id,
                targetId: selectedAssistant.id,
                targetName: selectedAssistant.name,
              });
            }
            await send(text, uploaded.length > 0 ? uploaded : undefined);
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
  onSend: (text: string, attachments: ChatComposerAttachment[], target?: AgentAgencyPickerValue | null) => void | Promise<void>;
  isSidebarCollapsed: boolean;
  onExpandSidebar: () => void;
  defaultAgentName?: string;
  agents: ChatAgent[];
  selectedAgentId: string | null;
  onSelectedAgentChange: (agentId: string) => void;
}

function EmptyState({ onSend, isSidebarCollapsed, onExpandSidebar, defaultAgentName, agents, selectedAgentId, onSelectedAgentChange }: EmptyStateProps) {
  const [target, setTarget] = useState<AgentAgencyPickerValue | null>(null);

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
    <>
      <div style={headerStyle}>
        {isSidebarCollapsed && (
          <Button variant="ghost" size="sm" iconOnly onClick={onExpandSidebar} aria-label="Abrir lista">
            <Icon name="Menu" size="sm" />
          </Button>
        )}
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg-2)' }}>Chat</div>
        <div style={{ flex: 1 }} />
        <div style={{ width: 280, minWidth: 180 }}>
          <AgentAgencyPicker value={target} onChange={handleHeaderTargetChange} compact fullWidth />
        </div>
      </div>
      <div style={emptyStateStyle}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: 'var(--lk-fg)' }}>Nova conversa</h2>
        <div style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', textAlign: 'center', maxWidth: 360 }}>
          {defaultAgentName
            ? `Escolha um agente ou agência, descreva o trabalho e mantenha o histórico aqui. Padrão: ${displayChatAgentName(defaultAgentName)}.`
            : 'Nenhum assistente está disponível. Crie ou habilite um agente antes de iniciar.'}
        </div>
        <ChatComposer
          onSend={(text, attachments) => onSend(text, attachments, target)}
          agents={agents}
          selectedAgentId={selectedAgentId}
          onAgentChange={onSelectedAgentChange}
        />
      </div>
    </>
  );
}

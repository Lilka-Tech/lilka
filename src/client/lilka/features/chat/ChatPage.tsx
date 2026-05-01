import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentAgencyPicker, type AgentAgencyPickerValue } from '@/client/lilka/components/molecules/AgentAgencyPicker';
import { findDefaultChatAgent } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { messageContentToText } from '@/client/lilka/components/molecules/MessageContent';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { trpc } from '@/client/lilka/service';
import type { ConversationListItemResponse, ConversationResponse } from '@/server/lilka/conversations/inbound/response-dtos/conversation.response-dto';
import { ChatActionsMenu } from './components/ChatActionsMenu';
import { ChatComposer } from './components/ChatComposer';
import { ChatSidebar } from './components/ChatSidebar';
import { MessagesList } from './components/MessagesList';
import { RenameDialog } from './components/RenameDialog';
import { ShareDialog } from './components/ShareDialog';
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
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const { conversations, create } = useConversations({ surface: 'chat' });
  const { sidebarCollapsed, setSidebarCollapsed } = useWorkspaceChrome();
  const { toast, showInfo, showError, showSuccess, hideToast } = useToast();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const defaultAgent = useMemo(() => findDefaultChatAgent(agentsQuery.data ?? []), [agentsQuery.data]);

  // Auto-select most recent conversation on first load.
  useEffect(() => {
    if (!activeConversationId && conversations.length > 0) {
      setActiveConversationId(conversations[0]?.id ?? null);
    }
  }, [conversations, activeConversationId]);

  // If the selected conversation disappears (deleted), fall back to the next one.
  useEffect(() => {
    if (activeConversationId && !conversations.find((c) => c.id === activeConversationId)) {
      setActiveConversationId(conversations[0]?.id ?? null);
    }
  }, [conversations, activeConversationId]);

  const active = conversations.find((c) => c.id === activeConversationId) ?? null;

  const handleNewChat = async ({ kind, targetId, title }: { kind: 'agent' | 'agency'; targetId: string; title?: string }) => {
    const next = await create.mutateAsync({ kind, surface: 'chat', targetId, title: title ?? 'Nova conversa' });
    setActiveConversationId(next.id);
  };

  const handleNewDefaultChat = async () => {
    if (!defaultAgent) {
      showError('Nenhum agente padrão disponível');
      return;
    }
    await handleNewChat({ kind: 'agent', targetId: defaultAgent.id, title: 'Nova conversa' });
  };

  return (
    <div style={rootStyle}>
      <ChatSidebar conversations={conversations} activeId={activeConversationId} onSelect={setActiveConversationId} onNewChat={handleNewDefaultChat} />
      <div style={mainStyle}>
        {active ? (
          <ActiveChatPane
            conversation={active}
            isSidebarCollapsed={sidebarCollapsed}
            onExpandSidebar={() => setSidebarCollapsed(false)}
            onConversationDeleted={() => setActiveConversationId(null)}
            onNewChat={handleNewChat}
            onToastInfo={showInfo}
            onToastError={showError}
            onToastSuccess={showSuccess}
          />
        ) : (
          <EmptyState
            onNewChat={handleNewDefaultChat}
            isSidebarCollapsed={sidebarCollapsed}
            onExpandSidebar={() => setSidebarCollapsed(false)}
            defaultAgentName={defaultAgent?.name}
          />
        )}
      </div>
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
}

interface ActiveChatPaneProps {
  conversation: ConversationListItemResponse;
  isSidebarCollapsed: boolean;
  onExpandSidebar: () => void;
  onConversationDeleted: () => void;
  onNewChat: (args: { kind: 'agent' | 'agency'; targetId: string; title?: string }) => void | Promise<void>;
  onToastInfo: (message: string) => void;
  onToastError: (message: string) => void;
  onToastSuccess: (message: string) => void;
}

/**
 * ActiveChatPane — header (with AgentAgencyPicker + Compartilhar + kebab) +
 * MessagesList + ChatComposer. Delegates streaming to
 * `useConversationStream`, which calls `conversationRouter.streamAssistantReply`.
 * That use case now branches on `conversation.kind`: for `agent` it streams
 * directly via AiPort; for `agency` it creates a task of type='agency' and
 * proxies progress chunks.
 */
function ActiveChatPane({
  conversation,
  isSidebarCollapsed,
  onExpandSidebar,
  onConversationDeleted,
  onNewChat,
  onToastInfo,
  onToastError,
  onToastSuccess,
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

  const { messages, streaming, send, error, isLoading } = useConversationStream({
    conversationId: conversation.id,
    agentId: conversation.targetId,
    taskId,
  });

  // Fetch the full agent record for `kind === 'agent'` so the assistant bubble
  // shows the canonical name (e.g. "Assistente Geral") instead of a truncated
  // `targetName` snapshot persisted on the conversation row.
  const agentQuery = trpc.agentRouter.queryAgentById.useQuery({ id: conversation.targetId }, { enabled: conversation.kind === 'agent' });
  const resolvedAgentName = agentQuery.data?.name ?? conversation.targetName ?? null;

  // Fetch agency steps (names only) when this is an agency conversation, to
  // drive `AgencyFlowInline`. Skipped for agent-kind conversations.
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: conversation.targetId }, { enabled: conversation.kind === 'agency' });

  const agencySteps = useMemo(() => {
    if (conversation.kind !== 'agency') return undefined;
    const data = agencyQuery.data;
    if (!data || !data.steps || data.steps.length === 0) return undefined;
    return data.steps.map((s) => s.agent?.name ?? s.name);
  }, [conversation.kind, agencyQuery.data]);

  const pickerValue: AgentAgencyPickerValue = { kind: conversation.kind, id: conversation.targetId };

  const [shareOpen, setShareOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  const { update, remove } = useConversations({ surface: 'chat' });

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
      const snapshot: ConversationResponse = {
        id: conversation.id,
        title: conversation.title,
        kind: conversation.kind,
        surface: conversation.surface,
        targetId: conversation.targetId,
        targetName: conversation.targetName,
        pinned: conversation.pinned,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
        messages,
      };
      if (action === 'export-json') exportConversationAsJson(snapshot);
      else exportConversationAsMarkdown(snapshot);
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
        <AgentAgencyPicker
          value={pickerValue}
          onChange={(next) => {
            if (next.kind === conversation.kind && next.id === conversation.targetId) return;
            void Promise.resolve()
              .then(() => onNewChat({ kind: next.kind, targetId: next.id, title: 'Nova conversa' }))
              .catch((err: unknown) => {
                onToastError(err instanceof Error ? err.message : 'Erro ao criar conversa');
              });
          }}
          compact
        />
        <div style={{ flex: 1 }} />
        <Button variant="ghost" size="sm" onClick={() => setShareOpen(true)}>
          <Icon name="Copy" size="sm" /> Compartilhar
        </Button>
        <ChatActionsMenu onAction={handleMenuAction} />
      </div>

      <MessagesList
        conversation={{
          id: conversation.id,
          title: conversation.title,
          kind: conversation.kind,
          surface: conversation.surface,
          targetId: conversation.targetId,
          targetName: resolvedAgentName,
          pinned: conversation.pinned,
          createdAt: conversation.createdAt,
          updatedAt: conversation.updatedAt,
          messages,
        }}
        streaming={streaming}
        agencySteps={agencySteps}
      />

      {error && (
        <div style={{ padding: '6px 20px', fontSize: 11.5, color: 'var(--lk-danger, var(--lk-fg-3))', textAlign: 'center' }} role="alert">
          {error.message}
        </div>
      )}

      <ChatComposer
        onSend={async (text, attachments) => {
          const uploaded = await uploadAttachments(attachments, onToastError);
          if (attachments.length > 0 && uploaded.length === 0 && text.trim().length === 0) {
            // Every upload failed AND there's no text — nothing to send.
            return;
          }
          if (uploaded.length < attachments.length) {
            onToastInfo(`${attachments.length - uploaded.length} anexo(s) com falha no upload`);
          }
          await send(text, uploaded.length > 0 ? uploaded : undefined);
        }}
        disabled={isLoading || streaming !== null}
      />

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

interface EmptyStateProps {
  onNewChat: () => void | Promise<void>;
  isSidebarCollapsed: boolean;
  onExpandSidebar: () => void;
  defaultAgentName?: string;
}

function EmptyState({ onNewChat, isSidebarCollapsed, onExpandSidebar, defaultAgentName }: EmptyStateProps) {
  return (
    <>
      <div style={headerStyle}>
        {isSidebarCollapsed && (
          <Button variant="ghost" size="sm" iconOnly onClick={onExpandSidebar} aria-label="Abrir lista">
            <Icon name="Menu" size="sm" />
          </Button>
        )}
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg-2)' }}>Chat</div>
      </div>
      <div style={emptyStateStyle}>
        <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--lk-fg)' }}>Crie uma conversa</div>
        <div style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', textAlign: 'center', maxWidth: 360 }}>
          {defaultAgentName ? `Comece com ${defaultAgentName}.` : 'Nenhum agente padrão disponível.'}
        </div>
        <Button variant="primary" onClick={() => void onNewChat()}>
          <Icon name="Plus" size="sm" /> Nova conversa
        </Button>
      </div>
    </>
  );
}

import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentAgencyPicker, type AgentAgencyPickerValue } from '@/client/lilka/components/molecules/AgentAgencyPicker';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { trpc } from '@/client/lilka/service';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/response-dtos/conversation.response-dto';
import { ChatComposer } from './components/ChatComposer';
import { ChatSidebar } from './components/ChatSidebar';
import { MessagesList } from './components/MessagesList';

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

export function ChatPage() {
  const [collapsed, setCollapsed] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const { conversations, create } = useConversations();

  // Auto-select most recent conversation on first load.
  useEffect(() => {
    if (!activeConversationId && conversations.length > 0) {
      setActiveConversationId(conversations[0]?.id ?? null);
    }
  }, [conversations, activeConversationId]);

  const active = conversations.find((c) => c.id === activeConversationId) ?? null;

  const handleNewChat = async ({ kind, targetId, title }: { kind: 'agent' | 'agency'; targetId: string; title?: string }) => {
    const next = await create.mutateAsync({ kind, targetId, title: title ?? 'Nova conversa' });
    setActiveConversationId(next.id);
  };

  return (
    <div style={rootStyle}>
      <ChatSidebar
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        conversations={conversations}
        activeId={activeConversationId}
        onSelect={setActiveConversationId}
        onNewChat={handleNewChat}
      />
      <div style={mainStyle}>
        {active ? (
          <ActiveChatPane conversation={active} isSidebarCollapsed={collapsed} onExpandSidebar={() => setCollapsed(false)} />
        ) : (
          <EmptyState onNewChat={handleNewChat} isSidebarCollapsed={collapsed} onExpandSidebar={() => setCollapsed(false)} />
        )}
      </div>
    </div>
  );
}

interface ActiveChatPaneProps {
  conversation: ConversationListItemResponse;
  isSidebarCollapsed: boolean;
  onExpandSidebar: () => void;
}

/**
 * ActiveChatPane — header (with AgentAgencyPicker + Compartilhar) +
 * MessagesList + ChatComposer. Owns the per-conversation `taskId` synthesis
 * and the conversation-level stream hook.
 *
 * `useConversationStream` is task-based (see the hook's header comment:
 * "Round 3 will own creation"). Until a backend-owned task-for-conversation
 * path exists, we synthesize a stable uuid per conversationId and pass the
 * conversation's `targetId` as the `agentId`. For `kind === 'agency'`, this
 * is incorrect at the backend — agency streaming is not yet wired — but it
 * lets the UI compile and render the first turn. Flagged in the report.
 */
function ActiveChatPane({ conversation, isSidebarCollapsed, onExpandSidebar }: ActiveChatPaneProps) {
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

  // Fetch agency steps (names only) when this is an agency conversation, to
  // drive `AgencyFlowInline`. Skipped for agent-kind conversations.
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: conversation.targetId }, { enabled: conversation.kind === 'agency' });

  const agencySteps = useMemo(() => {
    if (conversation.kind !== 'agency') return undefined;
    const data = agencyQuery.data;
    if (!data || !data.steps || data.steps.length === 0) return undefined;
    return data.steps.map((s) => s.agent?.name ?? s.name);
  }, [conversation.kind, agencyQuery.data]);

  // Picker value is read from the conversation; changing it is intentionally
  // not supported (would require re-routing a thread across agents/agencies).
  const pickerValue: AgentAgencyPickerValue = { kind: conversation.kind, id: conversation.targetId };

  return (
    <>
      <div style={headerStyle}>
        {isSidebarCollapsed && (
          <Button variant="ghost" size="sm" iconOnly onClick={onExpandSidebar} aria-label="Abrir lista">
            <Icon name="List" size="sm" />
          </Button>
        )}
        <AgentAgencyPicker
          value={pickerValue}
          onChange={() => {
            /* no-op: changing target mid-conversation is not supported yet */
          }}
          compact
        />
        <div style={{ flex: 1 }} />
        <Button variant="ghost" size="sm">
          <Icon name="Copy" size="sm" /> Compartilhar
        </Button>
        <Button variant="ghost" size="sm" iconOnly aria-label="Mais ações">
          <Icon name="Dots" size="sm" />
        </Button>
      </div>

      <MessagesList
        conversation={{
          id: conversation.id,
          title: conversation.title,
          kind: conversation.kind,
          targetId: conversation.targetId,
          targetName: conversation.targetName,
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

      <ChatComposer onSend={(text) => send(text)} disabled={isLoading || streaming !== null} />
    </>
  );
}

interface EmptyStateProps {
  onNewChat: (args: { kind: 'agent' | 'agency'; targetId: string; title?: string }) => void | Promise<void>;
  isSidebarCollapsed: boolean;
  onExpandSidebar: () => void;
}

function EmptyState({ onNewChat, isSidebarCollapsed, onExpandSidebar }: EmptyStateProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [value, setValue] = useState<AgentAgencyPickerValue | null>(null);

  const handleChange = async (next: AgentAgencyPickerValue) => {
    setValue(next);
    setPickerOpen(false);
    await onNewChat({ kind: next.kind, targetId: next.id, title: 'Nova conversa' });
  };

  return (
    <>
      <div style={headerStyle}>
        {isSidebarCollapsed && (
          <Button variant="ghost" size="sm" iconOnly onClick={onExpandSidebar} aria-label="Abrir lista">
            <Icon name="List" size="sm" />
          </Button>
        )}
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg-2)' }}>Chat</div>
      </div>
      <div style={emptyStateStyle}>
        <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--lk-fg)' }}>Crie uma conversa</div>
        <div style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', textAlign: 'center', maxWidth: 360 }}>
          Escolha um agente ou uma agência para começar. A conversa ficará salva na lista à esquerda.
        </div>
        {pickerOpen ? (
          <AgentAgencyPicker value={value} onChange={handleChange} />
        ) : (
          <Button variant="primary" onClick={() => setPickerOpen(true)}>
            <Icon name="Plus" size="sm" /> Nova conversa
          </Button>
        )}
      </div>
    </>
  );
}

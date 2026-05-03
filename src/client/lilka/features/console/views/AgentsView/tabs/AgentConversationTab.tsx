import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import { ChatComposer } from '@/client/lilka/features/chat/components/ChatComposer';
import { MessagesList } from '@/client/lilka/features/chat/components/MessagesList';
import { uploadAttachments } from '@/client/lilka/features/chat/uploadAttachments';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import type { ConversationListItemResponse, ConversationResponse } from '@/server/lilka/conversations/inbound/response-dtos/conversation.response-dto';

export type AgentManagementTabId = 'config' | 'prompt' | 'skills' | 'runs';

export interface AgentConversationTabProps {
  agent: AgentResponse;
  selectedConversationId: string | null;
  onSelectConversation: (conversationId: string | null) => void;
}

const rootStyle: CSSProperties = {
  height: '100%',
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const threadStyle: CSSProperties = {
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
};

const loadingStyle: CSSProperties = {
  height: '100%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: 'var(--lk-fg-3)',
  fontSize: 12.5,
};

const emptyStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: 'var(--lk-fg-3)',
  fontSize: 12.5,
  padding: 24,
  textAlign: 'center',
};

const compactHeaderStyle: CSSProperties = {
  margin: '16px auto 0',
  width: 'min(720px, calc(100% - 40px))',
  border: '1px solid var(--lk-border)',
  background: 'color-mix(in srgb, var(--lk-panel) 76%, transparent)',
  borderRadius: 10,
  padding: '8px 10px',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minWidth: 0,
  boxShadow: 'var(--lk-sh-1)',
};

const compactMetaStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  color: 'var(--lk-fg-3)',
  fontSize: 10.5,
  fontFamily: 'var(--lk-ff-mono)',
  flexShrink: 0,
};

const metaPillStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  whiteSpace: 'nowrap',
};

function sortConversations(conversations: ConversationListItemResponse[]): ConversationListItemResponse[] {
  return [...conversations].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

function conversationTitle(agent: AgentResponse): string {
  return `Chat com ${agent.name}`;
}

export function AgentConversationTab({ agent, selectedConversationId, onSelectConversation }: AgentConversationTabProps) {
  const { conversations, create } = useConversations({ surface: 'chat' });
  const [createError, setCreateError] = useState<string | null>(null);
  const [localConversation, setLocalConversation] = useState<ConversationListItemResponse | null>(null);

  const agentConversations = useMemo(() => {
    const remote = conversations.filter((conversation) => conversation.kind === 'agent' && conversation.targetId === agent.id);
    if (localConversation && localConversation.targetId === agent.id && !remote.some((conversation) => conversation.id === localConversation.id)) {
      remote.push(localConversation);
    }
    return sortConversations(remote);
  }, [agent.id, conversations, localConversation]);

  useEffect(() => {
    if (selectedConversationId) return;
    onSelectConversation(agentConversations[0]?.id ?? null);
  }, [agentConversations, onSelectConversation, selectedConversationId]);

  useEffect(() => {
    if (selectedConversationId || create.isPending || agentConversations.length > 0) return;
    setCreateError(null);
    create.mutate(
      {
        kind: 'agent',
        surface: 'chat',
        targetId: agent.id,
        title: conversationTitle(agent),
      },
      {
        onSuccess: (created) => {
          setLocalConversation(created);
          onSelectConversation(created.id);
        },
        onError: (err) => setCreateError(err.message || 'Falha ao criar conversa.'),
      },
    );
  }, [agent, agentConversations.length, create, onSelectConversation, selectedConversationId]);

  const selectedConversation = agentConversations.find((conversation) => conversation.id === selectedConversationId) ?? agentConversations[0] ?? null;

  return (
    <div style={rootStyle}>
      {selectedConversation ? (
        <AgentConversationThread conversation={selectedConversation} agent={agent} />
      ) : (
        <div style={loadingStyle}>{createError ?? (create.isPending ? 'Criando conversa…' : 'Preparando conversa…')}</div>
      )}
    </div>
  );
}

function AgentConversationThread({ conversation, agent }: { conversation: ConversationListItemResponse; agent: AgentResponse }) {
  const { messages, streaming, send, error, isLoading } = useConversationStream({ conversationId: conversation.id, agentId: agent.id });
  const [uploadError, setUploadError] = useState<string | null>(null);
  const rootFilesQuery = trpc.filesystemRouter.listDirectory.useQuery({ path: '.' }, { staleTime: 30_000 });

  const promptFileCandidates = useMemo(
    () =>
      (rootFilesQuery.data ?? [])
        .filter((file) => !file.isDirectory)
        .slice(0, 100)
        .map((file) => ({ path: file.name, name: file.name })),
    [rootFilesQuery.data],
  );

  const fullConversation = useMemo<ConversationResponse>(
    () => ({
      id: conversation.id,
      title: conversation.title,
      kind: conversation.kind,
      surface: conversation.surface,
      targetId: conversation.targetId,
      targetName: agent.name,
      pinned: conversation.pinned,
      projectId: conversation.projectId,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
      messages,
    }),
    [agent.name, conversation, messages],
  );

  return (
    <div style={threadStyle}>
      <CompactAgentChatHeader agent={agent} />
      {messages.length === 0 && !streaming ? (
        <div style={emptyStyle}>Comece uma conversa. O histórico pode ser retomado em Runs.</div>
      ) : (
        <MessagesList conversation={fullConversation} streaming={streaming} />
      )}
      {(error || uploadError) && <div style={{ padding: '0 20px 8px', color: 'var(--lk-danger)', fontSize: 12 }}>{error?.message ?? uploadError}</div>}
      <ChatComposer
        disabled={isLoading || streaming !== null}
        fileCandidates={promptFileCandidates}
        onSend={async (text, attachments) => {
          setUploadError(null);
          const uploaded = await uploadAttachments(attachments, setUploadError);
          await send(text, uploaded.length > 0 ? uploaded : undefined);
        }}
      />
    </div>
  );
}

function CompactAgentChatHeader({ agent }: { agent: AgentResponse }) {
  return (
    <div style={compactHeaderStyle}>
      <EntityIdentityBadge kind="agent" name={agent.name} emoji={agent.emoji} size="sm" />
      <div style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <div style={{ fontSize: 12.5, fontWeight: 650, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {agent.name}
          </div>
          <span style={{ color: 'var(--lk-fg-4)', fontSize: 10.5, fontFamily: 'var(--lk-ff-mono)', flexShrink: 0 }}>v1</span>
        </div>
        <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 1 }}>
          {agent.description}
        </div>
      </div>
      <div style={compactMetaStyle}>
        <span style={metaPillStyle}>skills {(agent.skills ?? []).length}</span>
        <span style={metaPillStyle}>tools {(agent.toolPermissions ?? []).length}</span>
        <span style={{ ...metaPillStyle, maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis' }}>modelo {agent.model?.name ?? '—'}</span>
      </div>
    </div>
  );
}

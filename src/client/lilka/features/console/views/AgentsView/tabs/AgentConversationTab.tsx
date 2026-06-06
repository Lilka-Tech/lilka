// @ts-nocheck
import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ChatComposer } from '@/client/lilka/features/chat/components/ChatComposer';
import { MessagesList } from '@/client/lilka/features/chat/components/MessagesList';
import { uploadAttachments } from '@/client/lilka/features/chat/uploadAttachments';
import { useRootPromptFileCandidates } from '@/client/lilka/features/workspace-files';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import type { ConversationListItemResponse, ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';

export type AgentManagementTabId = 'config' | 'prompt' | 'skills' | 'runs';

type ConversationAgent = {
  id: string;
  name: string;
  description?: string | null;
  emoji?: string | null;
  skills?: unknown[];
  toolPermissions?: unknown[];
  toolCallPermissions?: unknown[];
  model?: { name?: string | null } | null;
};

export interface AgentConversationTabProps {
  agent: ConversationAgent;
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
  flex: 1,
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
  padding: 24,
};

const compactHeaderStyle: CSSProperties = {
  margin: 'clamp(10px, 3vw, 16px) auto 0',
  width: 'min(720px, calc(100% - 24px))',
  border: '1px solid var(--lk-border)',
  background: 'color-mix(in srgb, var(--lk-panel) 76%, transparent)',
  borderRadius: 10,
  padding: '8px 10px',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minWidth: 0,
  boxShadow: 'var(--lk-sh-1)',
  flexWrap: 'wrap',
};

const compactMetaStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  color: 'var(--lk-fg-3)',
  fontSize: 10.5,
  fontFamily: 'var(--lk-ff-mono)',
  flex: '1 1 180px',
  justifyContent: 'flex-end',
  flexWrap: 'wrap',
  minWidth: 0,
};

const metaPillStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  whiteSpace: 'nowrap',
};

const textClampStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
};

type ClientConversationListItem = Omit<ConversationListItemResponse, 'createdAt' | 'updatedAt'> & {
  createdAt: string;
  updatedAt: string;
};

function sortConversations(conversations: ClientConversationListItem[]): ClientConversationListItem[] {
  return [...conversations].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

function conversationTitle(agent: ConversationAgent): string {
  return `Chat com ${agent.name}`;
}

export function AgentConversationTab({ agent, selectedConversationId, onSelectConversation }: AgentConversationTabProps) {
  const { conversations, create } = useConversations({ surface: 'chat' });
  const [createError, setCreateError] = useState<string | null>(null);
  const [localConversation, setLocalConversation] = useState<ClientConversationListItem | null>(null);

  const agentConversations = useMemo(() => {
    const remote = (conversations as unknown as ClientConversationListItem[]).filter(
      (conversation) => conversation.kind === ConversationKind.AGENT && conversation.targetId === agent.id,
    );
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
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        targetId: agent.id,
        title: conversationTitle(agent),
      },
      {
        onSuccess: (created) => {
          setLocalConversation(created as unknown as ClientConversationListItem);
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
        <div style={loadingStyle}>
          {createError ? (
            <EmptyState icon="Chat" title="Não foi possível preparar a conversa" description={createError} tone="error" density="inline" role="alert" />
          ) : (
            <InlineStatus compact>{create.isPending ? 'Criando conversa para este agente.' : 'Preparando conversa deste agente.'}</InlineStatus>
          )}
        </div>
      )}
    </div>
  );
}

function AgentConversationThread({ conversation, agent }: { conversation: ClientConversationListItem; agent: ConversationAgent }) {
  const { messages, streaming, send, error, isLoading } = useConversationStream({ conversationId: conversation.id, agentId: agent.id });
  const [uploadError, setUploadError] = useState<string | null>(null);
  const promptFileCandidates = useRootPromptFileCandidates('code', { includeGitIgnoredFilter: false });

  const fullConversation = useMemo<ConversationResponse>(
    () =>
      ({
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
      }) as unknown as ConversationResponse,
    [agent.name, conversation, messages],
  );

  return (
    <div style={threadStyle}>
      <CompactAgentChatHeader agent={agent} />
      {messages.length === 0 && !streaming ? (
        <EmptyState
          icon="Chat"
          title="Teste este agente em conversa"
          description="Envie uma mensagem para validar o prompt, o modelo e as capacidades configuradas. As execuções continuam aparecendo na aba Execuções."
          density="fill"
          role="status"
        />
      ) : (
        <MessagesList conversation={fullConversation} streaming={streaming} />
      )}
      {(error || uploadError) && (
        <div style={{ padding: '0 20px 8px' }}>
          <InlineStatus tone="error" compact>
            {error?.message ?? uploadError}
          </InlineStatus>
        </div>
      )}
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

function CompactAgentChatHeader({ agent }: { agent: ConversationAgent }) {
  const toolsCount = (agent.toolCallPermissions ?? agent.toolPermissions ?? []).length;
  const description = agent.description?.trim() || 'Sem descrição para orientar quando usar este agente.';
  const modelName = agent.model?.name?.trim() || 'Sem modelo';

  return (
    <div style={compactHeaderStyle}>
      <EntityIdentityBadge kind="agent" name={agent.name} emoji={agent.emoji} size="sm" />
      <div style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <div title={agent.name} style={{ ...textClampStyle, fontSize: 12.5, fontWeight: 650, color: 'var(--lk-fg)' }}>
            {agent.name}
          </div>
          <span style={{ color: 'var(--lk-fg-4)', fontSize: 10.5, fontFamily: 'var(--lk-ff-mono)', flexShrink: 0 }}>v1</span>
        </div>
        <div title={description} style={{ ...textClampStyle, fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 1 }}>
          {description}
        </div>
      </div>
      <div style={compactMetaStyle}>
        <span style={metaPillStyle}>skills {(agent.skills ?? []).length}</span>
        <span style={metaPillStyle}>ferramentas {toolsCount}</span>
        <span title={`modelo ${modelName}`} style={{ ...metaPillStyle, maxWidth: '100%', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
          modelo {modelName}
        </span>
      </div>
    </div>
  );
}

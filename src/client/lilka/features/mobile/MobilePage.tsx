import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { trpc } from '@/client/lilka/service';

type ConversationSummary = {
  id: string;
  title: string;
  kind: string;
};

type TaskSummary = {
  id: string;
  title?: string | null;
  status?: string | null;
};

const pageStyle = {
  minHeight: '100%',
  width: '100%',
  display: 'grid',
  gridTemplateRows: 'auto 1fr',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
} as const;

const headerStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  padding: '14px 16px',
  borderBottom: '1px solid var(--lk-border)',
} as const;

const contentStyle = {
  minHeight: 0,
  display: 'grid',
  gridTemplateColumns: 'minmax(220px, 320px) minmax(0, 1fr)',
  minWidth: 0,
} as const;

const sidebarStyle = {
  minHeight: 0,
  overflow: 'auto',
  borderRight: '1px solid var(--lk-border)',
  padding: 12,
  minWidth: 0,
} as const;

const mainStyle = {
  minHeight: 0,
  display: 'grid',
  gridTemplateRows: '1fr auto',
  minWidth: 0,
} as const;

const buttonStyle = {
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '9px 10px',
  minHeight: 44,
  fontSize: 13,
  textAlign: 'left',
  cursor: 'pointer',
  minWidth: 0,
  width: '100%',
} as const;

const selectedButtonStyle = {
  ...buttonStyle,
  borderColor: 'var(--lk-accent)',
  background: 'var(--lk-accent-soft)',
} as const;

const itemTitleStyle = {
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  overflowWrap: 'anywhere',
} as const;

const itemMetaStyle = {
  color: 'var(--lk-fg-3)',
  fontSize: 12,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  overflowWrap: 'anywhere',
} as const;

const stateBlockStyle = {
  padding: 4,
  minWidth: 0,
} as const;

export function MobilePage() {
  const conversationsQuery = trpc.conversationRouter.queryConversations.useQuery({});
  const tasksQuery = trpc.taskRouter.queryTasks.useQuery({});
  const [conversationId, setConversationId] = useState<string | null>(null);
  const isNarrowViewport = useIsNarrowViewport();

  const conversations = useMemo(() => (conversationsQuery.data ?? []) as ConversationSummary[], [conversationsQuery.data]);
  const tasks = useMemo(() => (tasksQuery.data ?? []) as TaskSummary[], [tasksQuery.data]);
  const selectedConversationId = conversationId ?? conversations[0]?.id ?? null;

  return (
    <main style={pageStyle} aria-label="Lilka Mobile">
      <header style={headerStyle}>
        <div>
          <h1 style={{ fontSize: 14, fontWeight: 700, margin: 0 }}>Lilka Mobile</h1>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Chat e execuções remotas</div>
        </div>
      </header>
      <div style={{ ...contentStyle, gridTemplateColumns: isNarrowViewport ? 'minmax(0, 1fr)' : contentStyle.gridTemplateColumns }}>
        <aside
          aria-label="Conversas e execuções"
          style={{
            ...sidebarStyle,
            borderRight: isNarrowViewport ? 0 : sidebarStyle.borderRight,
            borderBottom: isNarrowViewport ? '1px solid var(--lk-border)' : 0,
          }}
        >
          <SectionTitle title="Conversas" />
          <div style={{ display: 'grid', gap: 8 }}>
            {conversationsQuery.isError && (
              <InlineStatus tone="error" title="Não foi possível carregar conversas" compact>
                {conversationsQuery.error?.message ?? 'Atualize a página para tentar novamente.'}
              </InlineStatus>
            )}
            {conversations.map((conversation) => {
              const selected = selectedConversationId === conversation.id;
              const title = getConversationTitle(conversation);
              return (
                <button
                  key={conversation.id}
                  type="button"
                  style={selected ? selectedButtonStyle : buttonStyle}
                  onClick={() => setConversationId(conversation.id)}
                  aria-current={selected ? 'page' : undefined}
                  aria-label={`Abrir conversa ${title}`}
                  title={title}
                >
                  <div style={{ ...itemTitleStyle, fontWeight: selected ? 700 : 500 }}>{title}</div>
                  <div style={itemMetaStyle}>{conversation.kind || 'conversa'}</div>
                </button>
              );
            })}
            {!conversations.length && !conversationsQuery.isError && (
              <div style={stateBlockStyle}>
                <EmptyState
                  icon={conversationsQuery.isLoading ? 'Refresh' : 'Chat'}
                  title={conversationsQuery.isLoading ? 'Carregando conversas' : 'Nenhuma conversa disponível'}
                  description={
                    conversationsQuery.isLoading
                      ? 'As conversas remotas vão aparecer aqui assim que o workspace responder.'
                      : 'Crie ou abra uma conversa no workspace para acompanhar pelo celular.'
                  }
                  density="inline"
                  role={conversationsQuery.isLoading ? 'status' : 'note'}
                />
              </div>
            )}
          </div>
          <SectionTitle title="Execuções" />
          <div style={{ display: 'grid', gap: 8 }}>
            {tasksQuery.isError && (
              <InlineStatus tone="error" title="Não foi possível carregar execuções" compact>
                {tasksQuery.error?.message ?? 'Atualize a página para tentar novamente.'}
              </InlineStatus>
            )}
            {tasks.slice(0, 12).map((task) => {
              const title = getTaskTitle(task);
              return (
                <div key={task.id} style={{ ...buttonStyle, cursor: 'default' }} title={title}>
                  <div style={{ ...itemTitleStyle, fontWeight: 600 }}>{title}</div>
                  <div style={itemMetaStyle}>{getTaskStatus(task.status)}</div>
                </div>
              );
            })}
            {!tasks.length && !tasksQuery.isError && (
              <div style={stateBlockStyle}>
                <EmptyState
                  icon={tasksQuery.isLoading ? 'Refresh' : 'Play'}
                  title={tasksQuery.isLoading ? 'Carregando execuções' : 'Nenhuma execução recente'}
                  description={
                    tasksQuery.isLoading
                      ? 'As execuções remotas vão aparecer aqui quando a lista terminar de carregar.'
                      : 'Quando agentes ou agências executarem tarefas, os status recentes aparecerão nesta lista.'
                  }
                  density="inline"
                  role={tasksQuery.isLoading ? 'status' : 'note'}
                />
              </div>
            )}
          </div>
        </aside>
        <section style={mainStyle} aria-label="Conversa selecionada">
          {selectedConversationId ? (
            <MobileConversation conversationId={selectedConversationId} isNarrowViewport={isNarrowViewport} />
          ) : (
            <div style={{ padding: 12 }}>
              <EmptyState
                icon="Chat"
                title="Selecione uma conversa"
                description="Escolha uma conversa na lista para ler mensagens e enviar uma resposta curta pelo mobile."
                density="inline"
                role="note"
              />
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function MobileConversation({ conversationId, isNarrowViewport }: { conversationId: string; isNarrowViewport: boolean }) {
  const [prompt, setPrompt] = useState('');
  const stream = useConversationStream({ conversationId });
  const hasMessages = stream.messages.length > 0 || Boolean(stream.streaming);
  const canSend = prompt.trim().length > 0 && !stream.streaming;

  return (
    <>
      <div style={{ minHeight: 0, overflow: 'auto', padding: 16, display: 'grid', alignContent: 'start', gap: 12, minWidth: 0 }}>
        {!hasMessages && !stream.error && (
          <EmptyState
            icon="Chat"
            title="Nenhuma mensagem carregada"
            description="As mensagens desta conversa aparecerão aqui. Envie uma nova mensagem para continuar o trabalho remoto."
            density="inline"
            role="note"
          />
        )}
        {stream.messages.map((message) => {
          const content = renderMessageContent(message.content) || 'Mensagem sem conteúdo visível.';
          return (
            <div key={`${message.role}-${message.createdAt}-${content.slice(0, 48)}`} style={{ maxWidth: 720, minWidth: 0 }}>
              <div style={{ color: 'var(--lk-fg-3)', fontSize: 11, fontWeight: 600 }}>{formatMessageRole(message.role)}</div>
              <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5, fontSize: 14, overflowWrap: 'anywhere' }}>{content}</div>
            </div>
          );
        })}
        {stream.streaming && (
          <div style={{ maxWidth: 720, minWidth: 0 }}>
            <div style={{ color: 'var(--lk-fg-3)', fontSize: 11, fontWeight: 600 }}>Assistente</div>
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5, fontSize: 14, overflowWrap: 'anywhere' }}>{stream.streaming.text}</div>
          </div>
        )}
        {stream.error && (
          <InlineStatus tone="error" title="Erro no stream da conversa" role="alert">
            {stream.error.message}
          </InlineStatus>
        )}
      </div>
      <form
        style={{
          display: 'grid',
          gridTemplateColumns: isNarrowViewport ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) auto',
          gap: 8,
          padding: 12,
          borderTop: '1px solid var(--lk-border)',
          minWidth: 0,
        }}
        onSubmit={(event) => {
          event.preventDefault();
          const value = prompt.trim();
          if (!value) return;
          setPrompt('');
          void stream.send(value);
        }}
      >
        <textarea
          aria-label="Mensagem para a conversa selecionada"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          rows={2}
          placeholder="Escreva uma mensagem"
          style={{
            minWidth: 0,
            resize: 'vertical',
            border: '1px solid var(--lk-border)',
            borderRadius: 6,
            background: 'var(--lk-bg-2)',
            color: 'var(--lk-fg)',
            padding: 10,
            font: 'inherit',
            minHeight: 44,
            maxHeight: 160,
            overflowWrap: 'anywhere',
          }}
        />
        <Button
          type="submit"
          variant="accent"
          leftIcon={<Icon name="Send" size="sm" />}
          disabled={!canSend}
          style={{ minHeight: 44, justifyContent: 'center', width: isNarrowViewport ? '100%' : undefined }}
        >
          Enviar mensagem
        </Button>
      </form>
    </>
  );
}

function SectionTitle({ title }: { title: string }) {
  return <div style={{ margin: '12px 0 8px', color: 'var(--lk-fg-2)', fontSize: 12, fontWeight: 700 }}>{title}</div>;
}

function getConversationTitle(conversation: ConversationSummary): string {
  const title = conversation.title?.trim();
  return title || 'Conversa sem título';
}

function getTaskTitle(task: TaskSummary): string {
  const title = task.title?.trim();
  return title || task.id || 'Execução sem título';
}

function getTaskStatus(status?: string | null): string {
  const value = status?.trim();
  return value || 'status desconhecido';
}

function formatMessageRole(role?: string): string {
  if (role === 'assistant') return 'Assistente';
  if (role === 'user') return 'Você';
  if (role === 'system') return 'Sistema';
  return role || 'Mensagem';
}

function useIsNarrowViewport(): boolean {
  const [isNarrow, setIsNarrow] = useState(() => (typeof window === 'undefined' ? false : window.innerWidth < 720));

  useEffect(() => {
    const update = () => setIsNarrow(window.innerWidth < 720);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  return isNarrow;
}

function renderMessageContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => {
      if (!part || typeof part !== 'object') return '';
      if ((part as { type?: string }).type === 'text') return (part as { text?: string }).text ?? '';
      if ((part as { name?: string }).name) return `[${(part as { name: string }).name}]`;
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

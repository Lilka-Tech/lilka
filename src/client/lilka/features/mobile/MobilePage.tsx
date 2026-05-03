import { useMemo, useState } from 'react';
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
} as const;

const sidebarStyle = {
  minHeight: 0,
  overflow: 'auto',
  borderRight: '1px solid var(--lk-border)',
  padding: 12,
} as const;

const mainStyle = {
  minHeight: 0,
  display: 'grid',
  gridTemplateRows: '1fr auto',
} as const;

const buttonStyle = {
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '8px 10px',
  fontSize: 13,
  textAlign: 'left',
  cursor: 'pointer',
} as const;

export function MobilePage() {
  const conversationsQuery = trpc.conversationRouter.queryConversations.useQuery({});
  const tasksQuery = trpc.tasksRouter.queryTasks.useQuery({});
  const [conversationId, setConversationId] = useState<string | null>(null);

  const conversations = useMemo(() => (conversationsQuery.data ?? []) as ConversationSummary[], [conversationsQuery.data]);
  const tasks = useMemo(() => (tasksQuery.data ?? []) as TaskSummary[], [tasksQuery.data]);
  const selectedConversationId = conversationId ?? conversations[0]?.id ?? null;

  return (
    <section style={pageStyle}>
      <header style={headerStyle}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>Lilka Mobile</div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Chat e execuções remotas</div>
        </div>
      </header>
      <div style={contentStyle}>
        <aside style={sidebarStyle}>
          <SectionTitle title="Conversas" />
          <div style={{ display: 'grid', gap: 8 }}>
            {conversations.map((conversation) => (
              <button key={conversation.id} type="button" style={buttonStyle} onClick={() => setConversationId(conversation.id)}>
                <div style={{ fontWeight: selectedConversationId === conversation.id ? 700 : 500 }}>{conversation.title}</div>
                <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>{conversation.kind}</div>
              </button>
            ))}
            {!conversations.length && <EmptyState text={conversationsQuery.isLoading ? 'Carregando conversas.' : 'Nenhuma conversa disponível.'} />}
          </div>
          <SectionTitle title="Execuções" />
          <div style={{ display: 'grid', gap: 8 }}>
            {tasks.slice(0, 12).map((task) => (
              <div key={task.id} style={{ ...buttonStyle, cursor: 'default' }}>
                <div style={{ fontWeight: 600 }}>{task.title ?? task.id}</div>
                <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>{task.status ?? 'unknown'}</div>
              </div>
            ))}
            {!tasks.length && <EmptyState text={tasksQuery.isLoading ? 'Carregando execuções.' : 'Nenhuma execução disponível.'} />}
          </div>
        </aside>
        <main style={mainStyle}>
          {selectedConversationId ? <MobileConversation conversationId={selectedConversationId} /> : <EmptyState text="Selecione uma conversa." />}
        </main>
      </div>
    </section>
  );
}

function MobileConversation({ conversationId }: { conversationId: string }) {
  const [prompt, setPrompt] = useState('');
  const stream = useConversationStream({ conversationId });

  return (
    <>
      <div style={{ minHeight: 0, overflow: 'auto', padding: 16, display: 'grid', alignContent: 'start', gap: 12 }}>
        {stream.messages.map((message) => (
          <div key={`${message.role}-${message.createdAt}-${renderMessageContent(message.content).slice(0, 48)}`} style={{ maxWidth: 720 }}>
            <div style={{ color: 'var(--lk-fg-3)', fontSize: 11, textTransform: 'uppercase' }}>{message.role}</div>
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5, fontSize: 14 }}>{renderMessageContent(message.content)}</div>
          </div>
        ))}
        {stream.streaming && (
          <div style={{ maxWidth: 720 }}>
            <div style={{ color: 'var(--lk-fg-3)', fontSize: 11, textTransform: 'uppercase' }}>assistant</div>
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5, fontSize: 14 }}>{stream.streaming.text}</div>
          </div>
        )}
        {stream.error && <div style={{ color: 'var(--destructive)', fontSize: 13 }}>{stream.error.message}</div>}
      </div>
      <form
        style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, padding: 12, borderTop: '1px solid var(--lk-border)' }}
        onSubmit={(event) => {
          event.preventDefault();
          const value = prompt.trim();
          if (!value) return;
          setPrompt('');
          void stream.send(value);
        }}
      >
        <textarea
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          rows={2}
          placeholder="Mensagem"
          style={{
            minWidth: 0,
            resize: 'none',
            border: '1px solid var(--lk-border)',
            borderRadius: 6,
            background: 'var(--lk-bg-2)',
            color: 'var(--lk-fg)',
            padding: 10,
            font: 'inherit',
          }}
        />
        <button type="submit" style={{ ...buttonStyle, textAlign: 'center', minWidth: 88 }}>
          Enviar
        </button>
      </form>
    </>
  );
}

function SectionTitle({ title }: { title: string }) {
  return <div style={{ margin: '12px 0 8px', color: 'var(--lk-fg-3)', fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>{title}</div>;
}

function EmptyState({ text }: { text: string }) {
  return <div style={{ color: 'var(--lk-fg-3)', fontSize: 13, padding: 12 }}>{text}</div>;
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

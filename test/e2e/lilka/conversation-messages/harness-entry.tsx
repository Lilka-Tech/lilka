import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, useSearchParams } from 'react-router-dom';
import { ConversationPresentationProvider } from '@/client/lilka/contexts/ConversationPresentationContext';
import { MessagesList } from '@/client/lilka/features/chat/components/MessagesList/MessagesList';
import { projectWorkConversationPath } from '@/client/lilka/lib/projectWorkspaceStorage';
import '@/client/lilka/globals.css';

const projectId = 'fixture-project';
const titles: Record<string, string> = {
  source: 'Planejamento principal',
  target: 'Revisão de contratos',
  side: 'Chat lateral: compatibilidade',
  subagent: 'Subagente: regressão',
};
const message = 'Verifique o contrato de envio entre chats. Preserve compatibilidade com o histórico existente e confirme o resultado dos testes.';
const now = new Date().toISOString();
function correspondence(target: string) {
  return {
    sourceConversationId: 'source',
    sourceConversationTitle: titles.source,
    targetConversationId: target,
    targetConversationTitle: titles[target],
    message,
  };
}
function Harness() {
  const [search] = useSearchParams();
  const id = search.get('conversation') ?? 'source';
  const incoming = correspondence(id);
  const messages =
    id === 'source'
      ? [
          { id: 'request', role: 'user', content: 'Envie a verificação aos chats de revisão, lateral e subagente.', createdAt: now },
          ...['target', 'side', 'subagent'].map((target) => ({
            id: `sent-${target}`,
            role: 'assistant',
            content: '',
            createdAt: now,
            toolCalls: [
              {
                id: `tool-${target}`,
                name: target === 'subagent' ? 'message_subagent' : 'send_message_to_conversation',
                input: JSON.stringify({ conversationId: target, message }),
                output: JSON.stringify({ conversationMessage: correspondence(target) }),
                status: 'done',
              },
            ],
          })),
        ]
      : [
          { id: 'incoming', role: 'user', content: message, createdAt: now, providerMetadata: { conversationMessage: incoming } },
          { id: 'answer', role: 'assistant', content: 'Recebi a solicitação. O remetente aparece acima da mensagem e abre o chat de origem.', createdAt: now },
          { id: 'legacy', role: 'user', content: 'Mensagem antiga sem metadados de origem.', createdAt: now },
        ];
  const conversation = { id, projectId, title: titles[id] ?? id, kind: 'agent', targetName: 'Assistente', messages } as Parameters<
    typeof MessagesList
  >[0]['conversation'];
  return (
    <ConversationPresentationProvider principal="conversation-message-fixture">
      <div style={{ minHeight: '100vh', background: 'var(--lk-bg-solid)', color: 'var(--lk-fg)', fontFamily: 'var(--lk-ff)' }}>
        <header style={{ padding: '18px 28px', borderBottom: '1px solid var(--lk-border)' }}>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginBottom: 8 }}>Lilka · Validação local de mensagens entre chats</div>
          <nav style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            {Object.entries(titles).map(([key, title]) => (
              <Link key={key} to={projectWorkConversationPath(projectId, key)}>
                {title}
              </Link>
            ))}
          </nav>
        </header>
        <main style={{ maxWidth: 940, margin: '0 auto', padding: '24px', height: 'calc(100vh - 100px)', display: 'flex', flexDirection: 'column' }}>
          <h1 style={{ fontSize: 20, margin: '0 0 22px' }} data-testid="conversation-title">
            {conversation.title}
          </h1>
          <MessagesList key={id} conversation={conversation} streaming={null} />
        </main>
      </div>
    </ConversationPresentationProvider>
  );
}
localStorage.setItem('lilka.ui-language', 'pt');
createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <Harness />
  </BrowserRouter>,
);

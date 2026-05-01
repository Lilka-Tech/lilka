import { type CSSProperties, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentMsg } from '@/client/lilka/components/molecules/AgentMsg';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import { trpc, trpcClient } from '@/client/lilka/service';

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '10px 20px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
};

const shareTokenMinLength = 16;
const shareTokenMaxLength = 128;
const shareLoadingTimeoutMs = 8000;

/**
 * Read-only view of a shared conversation snapshot. Opened via
 * `/share/:token`. Renders messages in the same style as the main /chat
 * page but without a composer. A "Continuar esta conversa" button forks
 * the snapshot into a new conversation owned by the viewer.
 */
export function SharedConversationPage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const rawToken = token?.trim() ?? '';
  const isTokenFormatValid = rawToken.length >= shareTokenMinLength && rawToken.length <= shareTokenMaxLength;

  const shareQuery = trpc.conversationRouter.resolveShareLink.useQuery({ token: rawToken }, { enabled: isTokenFormatValid, retry: false });
  const [messages, setMessages] = useState<NonNullable<typeof shareQuery.data>['messages']>([]);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [loadingTimedOut, setLoadingTimedOut] = useState(false);
  const forkMutation = trpc.conversationRouter.forkFromShare.useMutation();

  useEffect(() => {
    if (!shareQuery.data) return;
    setMessages(shareQuery.data.messages);
    setNextCursor(shareQuery.data.nextCursor);
  }, [shareQuery.data]);

  useEffect(() => {
    if (!isTokenFormatValid || !shareQuery.isLoading) {
      setLoadingTimedOut(false);
      return;
    }

    const timeout = window.setTimeout(() => setLoadingTimedOut(true), shareLoadingTimeoutMs);
    return () => window.clearTimeout(timeout);
  }, [isTokenFormatValid, shareQuery.isLoading]);

  if (!token) {
    return <Fallback title="Link inválido" message="Token ausente na URL." />;
  }
  if (!isTokenFormatValid) {
    return <Fallback title="Link inválido" message="Este endereço não tem um token de compartilhamento válido." />;
  }
  if (loadingTimedOut) {
    return <Fallback title="Não foi possível abrir o link" message="A validação demorou mais que o esperado. Tente novamente em alguns instantes." />;
  }
  if (shareQuery.isLoading) {
    return <ShareSkeleton />;
  }
  if (shareQuery.error) {
    return <Fallback title="Link indisponível" message={shareQuery.error.message} />;
  }
  if (!shareQuery.data) {
    return <Fallback title="Link indisponível" message="Nada a exibir." />;
  }

  const { title, expiresAt } = shareQuery.data;

  const handleFork = async () => {
    try {
      const result = await forkMutation.mutateAsync({ token: rawToken });
      navigate(`/chat?conversation=${result.id}`);
    } catch (err) {
      // TODO: surface via toast — keeping minimal UI for now
      console.error('fork failed', err);
    }
  };

  const loadMore = async () => {
    if (nextCursor == null) return;
    const page = await trpcClient.conversationRouter.resolveShareLink.query({ token: rawToken, cursor: nextCursor, limit: 100 });
    setMessages((prev) => [...prev, ...page.messages]);
    setNextCursor(page.nextCursor);
  };

  return (
    <div style={rootStyle}>
      <div style={headerStyle}>
        <Icon name="Chat" size="md" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--lk-fg)' }}>{title}</div>
          <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>snapshot compartilhado · expira em {new Date(expiresAt).toLocaleDateString()}</div>
        </div>
        <Button variant="primary" size="sm" onClick={() => void handleFork()} leftIcon={<Icon name="Send" size="sm" />} disabled={forkMutation.isPending}>
          {forkMutation.isPending ? 'Forkando…' : 'Continuar esta conversa'}
        </Button>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '32px 20px', display: 'flex', justifyContent: 'center' }}>
        <div style={{ width: '100%', maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 22 }}>
          {messages.length === 0 && <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Snapshot vazio.</div>}
          {messages.map((m, i) => {
            const key = `${m.createdAt ?? 'n'}-${i}`;
            if (m.role === 'user') return <UserMsg key={key} text={m.content} />;
            return <AgentMsg key={key} agentName={title} agentColor="var(--lk-accent)" agentAvatar={(title[0] ?? '◐').toUpperCase()} body={m.content} />;
          })}
          {nextCursor != null && (
            <Button variant="default" size="sm" onClick={() => void loadMore()}>
              Carregar mais
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function ShareSkeleton() {
  const lineStyle: CSSProperties = {
    height: 10,
    borderRadius: 999,
    background: 'var(--lk-border)',
    opacity: 0.65,
  };

  return (
    <div style={rootStyle} aria-live="polite" aria-busy="true">
      <div style={headerStyle}>
        <Icon name="Chat" size="md" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--lk-fg)' }}>Abrindo conversa compartilhada</div>
          <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>Validando o link recebido.</div>
        </div>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '32px 20px', display: 'flex', justifyContent: 'center' }}>
        <div style={{ width: '100%', maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 22 }}>
          <div style={{ ...lineStyle, width: '38%' }} />
          <div style={{ ...lineStyle, width: '100%', height: 72, borderRadius: 8 }} />
          <div style={{ ...lineStyle, width: '86%', height: 56, borderRadius: 8, alignSelf: 'flex-end' }} />
          <div style={{ ...lineStyle, width: '94%', height: 72, borderRadius: 8 }} />
        </div>
      </div>
    </div>
  );
}

function Fallback({ title, message }: { title: string; message: string }) {
  return (
    <div style={{ ...rootStyle, alignItems: 'center', justifyContent: 'center', padding: 40, textAlign: 'center' }}>
      <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--lk-fg)' }}>{title}</div>
      <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 6 }}>{message}</div>
    </div>
  );
}

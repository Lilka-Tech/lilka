import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card } from '@/client/lilka/components/molecules/Card';
import { Kv } from '@/client/lilka/components/molecules/Kv';
import { ChatComposer } from '@/client/lilka/features/chat/components/ChatComposer/ChatComposer';
import { MessagesList } from '@/client/lilka/features/chat/components/MessagesList/MessagesList';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';

export interface PlaygroundTabProps {
  agent: AgentResponse;
}

const rootStyle: CSSProperties = {
  height: '100%',
  display: 'grid',
  gridTemplateColumns: '1fr 280px',
  gap: 0,
};

/**
 * PlaygroundTab — micro-chat for testing an agent in isolation. Creates (or
 * reuses) a `Playground: <agent name>` conversation bound to this agent,
 * then borrows the same ChatComposer + MessagesList + useConversationStream
 * trio used on the main /chat page.
 *
 * Reset hits `deleteConversation` and creates a fresh one, which is simpler
 * than purging messages server-side and clearly signals "the slate is
 * clean" to the user.
 */
export function PlaygroundTab({ agent }: PlaygroundTabProps) {
  const utils = trpc.useUtils();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [ensureError, setEnsureError] = useState<string | null>(null);
  // Gate the createConversation call against StrictMode double-mount. The
  // ref survives the remount so the second effect run is a no-op.
  const startedRef = useRef<string | null>(null);

  const createConversationMutation = trpc.conversationRouter.createConversation.useMutation({
    onError: (err) => setEnsureError(err.message || 'Falha ao criar conversa'),
  });
  const deleteConversationMutation = trpc.conversationRouter.deleteConversation.useMutation();

  useEffect(() => {
    if (startedRef.current === agent.id) return;
    startedRef.current = agent.id;
    let cancelled = false;
    const ensure = async () => {
      try {
        const created = await createConversationMutation.mutateAsync({
          title: `Playground: ${agent.name}`,
          kind: 'agent',
          targetId: agent.id,
        });
        if (!cancelled) setConversationId(created.id);
      } catch (err) {
        if (!cancelled) {
          setEnsureError(err instanceof Error ? err.message : String(err));
          // Allow retry by clearing the gate
          startedRef.current = null;
        }
      }
    };
    void ensure();
    return () => {
      cancelled = true;
    };
    // biome-ignore lint/correctness/useExhaustiveDependencies: mutation ref is stable across renders
  }, [agent.id, agent.name, createConversationMutation.mutateAsync]);

  const reset = async () => {
    if (conversationId) {
      await deleteConversationMutation.mutateAsync({ id: conversationId }).catch(() => {});
    }
    setConversationId(null);
    setEnsureError(null);
    try {
      const created = await createConversationMutation.mutateAsync({
        title: `Playground: ${agent.name}`,
        kind: 'agent',
        targetId: agent.id,
      });
      setConversationId(created.id);
    } catch (err) {
      setEnsureError(err instanceof Error ? err.message : String(err));
    }
    void utils.conversationRouter.queryConversations.invalidate();
  };

  return (
    <div style={rootStyle}>
      <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, padding: 20 }}>
        <Card
          pad={false}
          title="Playground"
          subtitle="Teste o agente em isolamento — mesmas configs que uma agência real usaria"
          right={
            <Button variant="ghost" size="sm" leftIcon={<Icon name="Refresh" size="sm" />} onClick={reset} disabled={!conversationId}>
              Resetar
            </Button>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', minHeight: 360, maxHeight: 'calc(100vh - 260px)' }}>
            {conversationId ? <PlaygroundChat conversationId={conversationId} agentId={agent.id} /> : <PlaygroundPlaceholder error={ensureError} />}
          </div>
        </Card>
      </div>
      <div style={{ padding: '20px 20px 20px 0', display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>
        <Card title="Sessão">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Kv k="modelo" v={agent.model?.name ?? '—'} />
            <Kv k="temp" v={agent.temperature ?? 0.7} />
            <Kv k="max tokens" v={(agent.maxTokens ?? 4096).toLocaleString()} />
            <Kv k="skills" v={(agent.skills ?? []).length} />
            <Kv k="tools" v={(agent.toolPermissions ?? []).length} />
          </div>
        </Card>
        <Card title="Eval" subtitle="Rodar testes regressivos">
          <Button
            style={{ width: '100%', justifyContent: 'center' }}
            leftIcon={<Icon name="Play" size="sm" />}
            disabled
            title="Suite de eval — depende do módulo de eval-runner"
          >
            Rodar suite
          </Button>
          <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', marginTop: 8, textAlign: 'center' }}>último resultado: indisponível</div>
        </Card>
      </div>
    </div>
  );
}

function PlaygroundChat({ conversationId, agentId }: { conversationId: string; agentId: string }) {
  const conversationQuery = trpc.conversationRouter.queryConversationById.useQuery({ id: conversationId });
  const { streaming, send, error } = useConversationStream({ conversationId, agentId });

  return (
    <>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {conversationQuery.data && <MessagesList conversation={conversationQuery.data} streaming={streaming} />}
        {!conversationQuery.data && conversationQuery.isLoading && (
          <div style={{ padding: 24, fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Carregando conversa…</div>
        )}
      </div>
      {error && (
        <div
          role="alert"
          style={{ padding: '6px 16px', fontSize: 11.5, color: 'var(--lk-err)', background: 'var(--lk-bg-2)', borderTop: '1px solid var(--lk-border)' }}
        >
          {error.message}
        </div>
      )}
      <div style={{ borderTop: '1px solid var(--lk-border)' }}>
        <ChatComposer
          onSend={async (text) => {
            if (!text.trim()) return;
            await send(text);
          }}
          disabled={streaming !== null}
          placeholder={`Mensagem para este agente…`}
        />
      </div>
    </>
  );
}

function PlaygroundPlaceholder({ error }: { error: string | null }) {
  return (
    <div
      style={{
        padding: 40,
        minHeight: 360,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        color: 'var(--lk-fg-3)',
        fontSize: 12.5,
        textAlign: 'center',
      }}
    >
      <Icon name="Chat" size="lg" />
      {error ? <div style={{ color: 'var(--lk-err)' }}>Não foi possível iniciar o playground: {error}</div> : <div>Preparando sessão…</div>}
    </div>
  );
}

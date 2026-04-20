import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card } from '@/client/lilka/components/molecules/Card';
import { Kv } from '@/client/lilka/components/molecules/Kv';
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
 * PlaygroundTab — micro-chat for testing an agent in isolation.
 *
 * NOTE (gap): wiring a live stream requires a pre-existing `taskId`
 * (`useConversationStream` contract). Creating a transient task in the
 * client isn't cheap — it needs a conversation aggregate + task row + agent
 * stream attachment. Round-3 ships the layout and delegates the actual chat
 * to the existing `/chat` surface (there's already a CTA to jump there).
 * A focused round-4 task will own the transient-session setup.
 */
export function PlaygroundTab({ agent }: PlaygroundTabProps) {
  return (
    <div style={rootStyle}>
      <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, padding: 20 }}>
        <Card
          pad={false}
          title="Playground"
          subtitle="Teste o agente em isolamento — mesmas configs que uma agência real usaria"
          right={
            <Button variant="ghost" size="sm" leftIcon={<Icon name="Refresh" size="sm" />}>
              Resetar
            </Button>
          }
        >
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
            <div>Playground inline está em construção.</div>
            <div style={{ fontSize: 11 }}>Use o modo Chat pra conversar com {agent.name} enquanto a página nova não chega.</div>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Icon name="Send" size="sm" />}
              onClick={() => {
                window.location.href = '/chat';
              }}
            >
              Ir pro Chat
            </Button>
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
          <Button style={{ width: '100%', justifyContent: 'center' }} leftIcon={<Icon name="Play" size="sm" />}>
            Rodar suite
          </Button>
          <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', marginTop: 8, textAlign: 'center' }}>último resultado: indisponível</div>
        </Card>
      </div>
    </div>
  );
}

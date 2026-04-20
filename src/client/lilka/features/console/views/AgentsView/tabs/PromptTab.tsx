import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card } from '@/client/lilka/components/molecules/Card';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';

export interface PromptTabProps {
  agent: AgentResponse;
}

const rootStyle: CSSProperties = {
  height: '100%',
  padding: 20,
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) 280px',
  gap: 14,
};

/**
 * PromptTab — large system-prompt textarea + variables sidebar card.
 * Save is visual-only today (mock-compatible); wire to `updateAgent` in round-4.
 */
export function PromptTab({ agent }: PromptTabProps) {
  const chars = agent.systemPrompt?.length ?? 0;
  const approxTokens = Math.round(chars / 4);

  return (
    <div style={rootStyle}>
      <Card
        title="System Prompt"
        subtitle="Instruções base que orientam todo comportamento do agente"
        pad={false}
        right={
          <div style={{ display: 'flex', gap: 6 }}>
            <Button variant="ghost" size="sm" leftIcon={<Icon name="Sparkles" size="sm" />}>
              Sugerir
            </Button>
            <Button variant="ghost" size="sm" leftIcon={<Icon name="Git" size="sm" />}>
              Versões
            </Button>
          </div>
        }
      >
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <textarea
            defaultValue={agent.systemPrompt}
            style={{
              width: '100%',
              minHeight: 360,
              padding: 14,
              background: 'var(--lk-bg-2)',
              border: '1px solid var(--lk-border)',
              borderRadius: 8,
              fontFamily: 'var(--lk-ff-mono)',
              fontSize: 12.5,
              lineHeight: 1.7,
              color: 'var(--lk-fg)',
              outline: 'none',
              resize: 'vertical',
            }}
          />
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 11,
              color: 'var(--lk-fg-3)',
              fontFamily: 'var(--lk-ff-mono)',
            }}
          >
            <span>
              ~{approxTokens} tokens · {chars.toLocaleString()} chars
            </span>
            <span>não salvo</span>
          </div>
        </div>
      </Card>

      <Card title="Variáveis" subtitle="Injetadas no prompt em runtime">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {[
            { name: '{{input.topic}}', desc: 'Tópico vindo do input' },
            { name: '{{input.scope}}', desc: 'Escopo da pesquisa' },
            { name: '{{agency.name}}', desc: 'Nome da agência atual' },
            { name: '{{now}}', desc: 'Data/hora ISO' },
          ].map((v) => (
            <div key={v.name} style={{ padding: '8px 10px', background: 'var(--lk-bg-2)', borderRadius: 6, border: '1px solid var(--lk-border)' }}>
              <div className="lk-mono" style={{ fontSize: 11.5, color: 'var(--lk-accent)', fontWeight: 500 }}>
                {v.name}
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', marginTop: 1 }}>{v.desc}</div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

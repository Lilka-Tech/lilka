import { type CSSProperties, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card } from '@/client/lilka/components/molecules/Card';
import { useDebouncedAgentUpdate } from '@/client/lilka/hooks';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import { SaveStatusLabel } from './SaveStatusLabel';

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
 * PromptTab — system-prompt textarea wired to `agentRouter.updateAgent` via
 * `useDebouncedAgentUpdate`. "Sugerir" and "Versões" buttons are rendered
 * disabled with explanatory tooltips; they will light up once the suggest
 * endpoint and agent-version history land as separate epics.
 */
export function PromptTab({ agent }: PromptTabProps) {
  const { updateField, status, error, lastSavedAt, flush } = useDebouncedAgentUpdate(agent.id);
  const [systemPrompt, setSystemPrompt] = useState(agent.systemPrompt ?? '');

  useEffect(() => {
    setSystemPrompt(agent.systemPrompt ?? '');
  }, [agent.id, agent.systemPrompt]);

  const chars = systemPrompt.length;
  const approxTokens = Math.round(chars / 4);

  return (
    <div style={rootStyle}>
      <Card
        title="System Prompt"
        subtitle="Instruções base que orientam todo comportamento do agente"
        pad={false}
        right={
          <div style={{ display: 'flex', gap: 6 }}>
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="Sparkles" size="sm" />}
              disabled
              title="Sugestão via IA — em desenvolvimento"
            >
              Sugerir
            </Button>
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="Git" size="sm" />}
              disabled
              title="Histórico de versões — depende do módulo de agent-versions"
            >
              Versões
            </Button>
          </div>
        }
      >
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <textarea
            value={systemPrompt}
            onChange={(e) => {
              setSystemPrompt(e.target.value);
              if (e.target.value.trim().length > 0) updateField('systemPrompt', e.target.value);
            }}
            onBlur={flush}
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
            <SaveStatusLabel status={status} error={error} lastSavedAt={lastSavedAt} />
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

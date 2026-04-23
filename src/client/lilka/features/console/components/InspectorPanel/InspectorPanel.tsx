import { type CSSProperties, useMemo } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Field } from '@/client/lilka/components/molecules/Field';
import { Slider } from '@/client/lilka/components/molecules/Slider';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/response-dtos/step.response-dto';
import { pickAgentAvatar, pickAgentColor, SYNTHETIC_END_ID, SYNTHETIC_START_ID } from '../FlowCanvas/FlowCanvas.helpers';

export interface InspectorPanelProps {
  agencyId: string;
  selectedStepId: string | null;
}

const sectionLabel: CSSProperties = {
  fontSize: 10.5,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  color: 'var(--lk-fg-4)',
  fontWeight: 600,
  marginBottom: 12,
};

export function InspectorPanel({ agencyId, selectedStepId }: InspectorPanelProps) {
  const stepsQuery = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, { enabled: !!agencyId });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();

  const steps: StepResponse[] = (stepsQuery.data ?? []) as StepResponse[];
  const agents: AgentResponse[] = (agentsQuery.data ?? []) as AgentResponse[];

  const agentMap = useMemo(() => {
    const map = new Map<string, AgentResponse>();
    for (const a of agents) map.set(a.id, a);
    return map;
  }, [agents]);

  if (!selectedStepId) {
    return <EmptyState />;
  }

  if (selectedStepId === SYNTHETIC_START_ID || selectedStepId === SYNTHETIC_END_ID) {
    const isStart = selectedStepId === SYNTHETIC_START_ID;
    return <TerminalDetail label={isStart ? 'Trigger' : 'Saída'} subtitle={isStart ? 'Ponto de entrada da agência.' : 'Coleta o resultado final do flow.'} />;
  }

  const step = steps.find((s) => s.id === selectedStepId);
  if (!step) {
    return <EmptyState message="Etapa não encontrada nesta agência." />;
  }

  const agent = step.agentId ? agentMap.get(step.agentId) : undefined;
  if (!agent) {
    return <TerminalDetail label={step.name ?? 'Step'} subtitle={step.description ?? 'Etapa sem agente atribuído.'} />;
  }

  const color = pickAgentColor(step.agentId ?? step.id);
  const avatar = pickAgentAvatar(agent.name);
  const temperature = agent.temperature ?? 0.7;
  const maxTokens = agent.maxTokens ?? 4096;
  const skills = agent.skills ?? [];
  const tools = agent.toolPermissions ?? [];

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>
      <div style={sectionLabel}>Inspector</div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: 8,
            background: color,
            color: '#fff',
            display: 'grid',
            placeItems: 'center',
            fontSize: 20,
            fontFamily: 'var(--lk-ff-mono)',
            flexShrink: 0,
          }}
        >
          {avatar}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{agent.name}</div>
          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{agent.description}</div>
        </div>
        <div style={{ flex: 1 }} />
        <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="Arrow" size="sm" />} data-tip="Abrir agente" />
      </div>

      <Field label="Modelo">
        <Button
          style={{ width: '100%', justifyContent: 'space-between' }}
          leftIcon={<Icon name="Model" size="sm" style={{ color: 'var(--lk-fg-3)' }} />}
          rightIcon={<Icon name="Chev" size="sm" style={{ color: 'var(--lk-fg-3)' }} />}
        >
          <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {agent.model?.name ?? 'Sem modelo'}
          </span>
        </Button>
        {agent.model?.provider?.name && (
          <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', marginTop: 4, fontFamily: 'var(--lk-ff-mono)' }}>via {agent.model.provider.name}</div>
        )}
      </Field>

      <div>
        <Slider label="Temperatura" value={temperature} min={0} max={1} step={0.05} format={(v) => v.toFixed(2)} />
      </div>

      <Field label="Max Tokens">
        <input
          type="number"
          min={1}
          max={200_000}
          step={256}
          value={maxTokens}
          readOnly
          aria-label="Max tokens"
          className="lk-mono"
          style={{
            width: '100%',
            height: 30,
            background: 'var(--lk-bg-2)',
            color: 'var(--lk-fg)',
            border: '1px solid var(--lk-border)',
            borderRadius: 6,
            padding: '0 10px',
            fontSize: 12,
            fontFamily: 'var(--lk-ff-mono)',
          }}
        />
      </Field>

      <Field label="Skills">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {skills.length === 0 && <div style={{ fontSize: 11.5, color: 'var(--lk-fg-4)' }}>Nenhuma skill atribuída.</div>}
          {skills.map((skill) => (
            <div
              key={skill.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 8px',
                background: 'var(--lk-bg-2)',
                borderRadius: 6,
                border: '1px solid var(--lk-border)',
              }}
            >
              <Icon name="Sparkles" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
              <span style={{ fontSize: 12, fontWeight: 500 }}>{skill.name}</span>
            </div>
          ))}
        </div>
      </Field>

      <Field label="Tools">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {tools.length === 0 && <div style={{ fontSize: 11.5, color: 'var(--lk-fg-4)' }}>Nenhuma tool custom.</div>}
          {tools.map((tool) => (
            <div
              key={tool.toolId}
              style={{
                padding: '6px 8px',
                background: 'var(--lk-bg-2)',
                borderRadius: 6,
                border: '1px solid var(--lk-border)',
              }}
            >
              <div className="lk-mono" style={{ fontSize: 11.5, fontWeight: 500 }}>
                {tool.toolId}
              </div>
            </div>
          ))}
        </div>
      </Field>

      <Field label="System Prompt" right={<Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="Arrow" size="sm" />} />}>
        <div
          style={{
            fontSize: 11.5,
            color: 'var(--lk-fg-2)',
            padding: 8,
            background: 'var(--lk-bg-2)',
            borderRadius: 6,
            border: '1px solid var(--lk-border)',
            maxHeight: 90,
            overflow: 'hidden',
            position: 'relative',
            lineHeight: 1.5,
            whiteSpace: 'pre-wrap',
          }}
        >
          {agent.systemPrompt}
          <div
            style={{
              position: 'absolute',
              inset: 'auto 0 0 0',
              height: 24,
              background: 'linear-gradient(transparent, var(--lk-bg-2))',
            }}
          />
        </div>
      </Field>
    </div>
  );
}

function EmptyState({ message }: { message?: string }) {
  return (
    <div style={{ padding: 20, color: 'var(--lk-fg-3)', fontSize: 12.5 }}>
      <div style={sectionLabel}>Inspector</div>
      {message ?? 'Selecione um nó pra ver parâmetros.'}
    </div>
  );
}

function TerminalDetail({ label, subtitle }: { label: string; subtitle: string }) {
  return (
    <div style={{ padding: 20, color: 'var(--lk-fg-3)', fontSize: 12.5 }}>
      <div style={sectionLabel}>Inspector</div>
      <div style={{ fontWeight: 600, color: 'var(--lk-fg)', fontSize: 14, marginBottom: 4 }}>{label}</div>
      <div>{subtitle}</div>
    </div>
  );
}

import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Card } from '@/client/lilka/components/molecules/Card';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Row } from '@/client/lilka/components/molecules/Row';
import { Slider } from '@/client/lilka/components/molecules/Slider';
import { useDebouncedAgentUpdate } from '@/client/lilka/hooks';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import { AgentUsageCard } from './AgentUsageCard';
import { AgentUsedByCard } from './AgentUsedByCard';
import { SaveStatusLabel } from './SaveStatusLabel';

export interface ConfigTabProps {
  agent: AgentResponse;
}

const rootStyle: CSSProperties = {
  height: '100%',
  overflowY: 'auto',
  overflowX: 'hidden',
  padding: 20,
  display: 'grid',
  gap: 14,
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))',
  alignItems: 'start',
  minWidth: 0,
};

const AVATAR_GLYPHS = ['◐', '◑', '◒', '◓', '◢', '◣', '◤', '◥', '◉', '◎', '◧', '◨'];

/**
 * ConfigTab — identity, model, and parameters for an agent. Fields are
 * controlled and persist through `agentRouter.updateAgent` via
 * `useDebouncedAgentUpdate`. "Limites & Orçamento" fields are NOT in the
 * agent schema yet; they are displayed disabled with an "em definição" tag
 * to avoid faking persistence.
 */
export function ConfigTab({ agent }: ConfigTabProps) {
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const models = modelsQuery.data ?? [];

  const { updateField, status, error, lastSavedAt } = useDebouncedAgentUpdate(agent.id);

  const [name, setName] = useState(agent.name ?? '');
  const [description, setDescription] = useState(agent.description ?? '');
  const [modelId, setModelId] = useState(agent.model?.id);
  const [modelSearch, setModelSearch] = useState('');
  const [temperature, setTemperature] = useState(agent.temperature ?? 0.7);
  const [topP, setTopP] = useState(agent.topP ?? 0.95);
  const [maxTokens, setMaxTokens] = useState(agent.maxTokens ?? 4096);
  const [frequencyPenalty, setFrequencyPenalty] = useState(agent.frequencyPenalty ?? 0);

  // Resync local state if the agent id changes (swapping agents in the panel)
  useEffect(() => {
    setName(agent.name ?? '');
    setDescription(agent.description ?? '');
    setModelId(agent.model?.id);
    setTemperature(agent.temperature ?? 0.7);
    setTopP(agent.topP ?? 0.95);
    setMaxTokens(agent.maxTokens ?? 4096);
    setFrequencyPenalty(agent.frequencyPenalty ?? 0);
  }, [agent.name, agent.description, agent.model?.id, agent.temperature, agent.topP, agent.maxTokens, agent.frequencyPenalty]);

  const avatarGlyph = (name ?? '◐').trim()[0] ?? '◐';
  const filteredModels = useMemo(() => {
    const query = modelSearch.trim().toLowerCase();
    if (!query) return models;
    return models.filter((model) => {
      const providerName = model.provider?.name ?? '';
      return `${model.name} ${providerName}`.toLowerCase().includes(query);
    });
  }, [modelSearch, models]);

  return (
    <div style={rootStyle}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
        <Card
          title="Identidade"
          subtitle="Como o agente aparece para outras agências e no marketplace"
          right={<SaveStatusLabel status={status} error={error} lastSavedAt={lastSavedAt} />}
        >
          <Row label="Nome">
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (e.target.value.trim().length > 0) updateField('name', e.target.value);
              }}
              style={inputStyle}
            />
          </Row>
          <Row label="Descrição">
            <textarea
              rows={2}
              style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5, minHeight: 78, height: 'auto', padding: '10px 12px' }}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                if (e.target.value.trim().length > 0) updateField('description', e.target.value);
              }}
            />
          </Row>
          <Row label="Avatar">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {AVATAR_GLYPHS.map((s) => {
                const selected = s === avatarGlyph;
                return (
                  <button
                    key={s}
                    type="button"
                    disabled
                    title="Avatar deriva do nome hoje"
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 6,
                      background: selected ? 'var(--lk-accent)' : 'var(--lk-bg-2)',
                      color: selected ? '#fff' : 'var(--lk-fg-2)',
                      border: `1px solid ${selected ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                      cursor: 'not-allowed',
                      fontSize: 15,
                      fontFamily: 'var(--lk-ff-mono)',
                      opacity: 0.7,
                    }}
                  >
                    {s}
                  </button>
                );
              })}
            </div>
          </Row>
        </Card>

        <Card title="Modelo" subtitle="A família e variante do LLM que este agente usa">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ position: 'relative' }}>
              <input
                value={modelSearch}
                onChange={(e) => setModelSearch(e.target.value)}
                placeholder="Buscar por modelo ou provider..."
                style={{ ...inputStyle, paddingLeft: 10 }}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 320, overflowY: 'auto', paddingRight: 2 }}>
              {filteredModels.map((m) => {
                const selected = m.id === modelId;
                return (
                  <label
                    key={m.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: 12,
                      background: selected ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
                      border: `1px solid ${selected ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                      borderRadius: 8,
                      cursor: 'pointer',
                      minWidth: 0,
                    }}
                  >
                    <input
                      type="radio"
                      name="model"
                      checked={selected}
                      onChange={() => {
                        setModelId(m.id);
                        updateField('modelId', m.id);
                      }}
                      style={{ accentColor: 'var(--lk-accent)' }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <span style={{ fontWeight: 600, fontSize: 13, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {m.name}
                        </span>
                        {m.provider?.name && <Chip style={{ fontSize: 10 }}>{m.provider.name}</Chip>}
                      </div>
                      <div
                        className="lk-mono"
                        style={{ marginTop: 3, fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                      >
                        {m.supportsTools ? 'tools' : 'sem tools'} · {m.supportsStreaming ? 'streaming' : 'sem streaming'}
                        {m.contextWindow ? ` · ${m.contextWindow.toLocaleString()} ctx` : ''}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
            {models.length === 0 && modelsQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando modelos…</div>}
            {!modelsQuery.isLoading && models.length > 0 && filteredModels.length === 0 && (
              <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Nenhum modelo encontrado.</div>
            )}
            {!modelsQuery.isLoading && models.length === 0 && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Nenhum modelo cadastrado.</div>}
          </div>
        </Card>

        <Card title="Parâmetros" subtitle="Controles finos de geração">
          <Slider
            label="Temperatura"
            value={temperature}
            max={1}
            step={0.05}
            help="Mais alto = mais criativo."
            onChange={(v) => {
              setTemperature(v);
              updateField('temperature', v);
            }}
          />
          <Slider
            label="Top P"
            value={topP}
            max={1}
            step={0.01}
            help="Nucleus sampling."
            onChange={(v) => {
              setTopP(v);
              updateField('topP', v);
            }}
          />
          <Slider
            label="Max tokens (output)"
            value={maxTokens}
            max={16_000}
            step={500}
            format={(v) => v.toLocaleString()}
            onChange={(v) => {
              setMaxTokens(Math.round(v));
              updateField('maxTokens', Math.round(v));
            }}
          />
          <Slider
            label="Penalidade de repetição"
            value={frequencyPenalty}
            min={-2}
            max={2}
            step={0.05}
            onChange={(v) => {
              setFrequencyPenalty(v);
              updateField('frequencyPenalty', v);
            }}
          />
        </Card>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
        <Card title="Limites & Orçamento" subtitle="Guardrails de custo" right={<Chip style={{ fontSize: 10 }}>em definição</Chip>}>
          <Row label="Custo máx / execução">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="lk-mono" style={{ color: 'var(--lk-fg-4)' }}>
                $
              </span>
              <input disabled defaultValue="1.00" style={{ ...inputStyle, width: 80, fontFamily: 'var(--lk-ff-mono)', opacity: 0.6 }} />
            </div>
          </Row>
          <Row label="Tokens máx / execução">
            <input disabled defaultValue="50000" style={{ ...inputStyle, width: 120, fontFamily: 'var(--lk-ff-mono)', opacity: 0.6 }} />
          </Row>
          <Row label="Timeout (s)">
            <input disabled defaultValue="120" style={{ ...inputStyle, width: 80, fontFamily: 'var(--lk-ff-mono)', opacity: 0.6 }} />
          </Row>
        </Card>

        <AgentUsageCard agentId={agent.id} />
        <AgentUsedByCard agentId={agent.id} />
      </div>
    </div>
  );
}

import type { CSSProperties } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Card } from '@/client/lilka/components/molecules/Card';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Row } from '@/client/lilka/components/molecules/Row';
import { Slider } from '@/client/lilka/components/molecules/Slider';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';

/**
 * Sparkline bars — decorative until an analytics endpoint for the
 * "usage (últimos 7 dias)" card is available. Named id field makes the keys
 * stable (biome's `noArrayIndexKey`).
 */
const SPARKLINE_BARS = [
  { id: 'd-13', h: 32 },
  { id: 'd-12', h: 48 },
  { id: 'd-11', h: 41 },
  { id: 'd-10', h: 55 },
  { id: 'd-9', h: 38 },
  { id: 'd-8', h: 62 },
  { id: 'd-7', h: 44 },
  { id: 'd-6', h: 51 },
  { id: 'd-5', h: 59 },
  { id: 'd-4', h: 71 },
  { id: 'd-3', h: 66 },
  { id: 'd-2', h: 58 },
  { id: 'd-1', h: 72 },
  { id: 'd-0', h: 80 },
];

export interface ConfigTabProps {
  agent: AgentResponse;
}

const rootStyle: CSSProperties = {
  height: '100%',
  overflowY: 'auto',
  padding: 20,
  display: 'grid',
  gap: 14,
  gridTemplateColumns: 'minmax(0, 1fr) 320px',
};

const AVATAR_GLYPHS = ['◐', '◑', '◒', '◓', '◢', '◣', '◤', '◥', '◉', '◎', '◧', '◨'];

/**
 * ConfigTab — identity, model, and parameters for an agent. Writes go through
 * `agentRouter.updateAgent` but the current mock is read-only visual fidelity
 * (TODO round-4: wire onBlur to debounced mutations).
 */
export function ConfigTab({ agent }: ConfigTabProps) {
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const models = modelsQuery.data ?? [];

  const temperature = agent.temperature ?? 0.7;
  const topP = agent.topP ?? 0.95;
  const maxTokens = agent.maxTokens ?? 4096;
  const selectedModelId = agent.model?.id;
  const avatarGlyph = (agent.name ?? '◐').trim()[0] ?? '◐';

  return (
    <div style={rootStyle}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Card title="Identidade" subtitle="Como o agente aparece para outras agências e no marketplace">
          <Row label="Nome">
            <input defaultValue={agent.name} style={inputStyle} />
          </Row>
          <Row label="Descrição">
            <textarea
              rows={2}
              style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5, height: 'auto', padding: '8px 10px' }}
              defaultValue={agent.description}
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
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 6,
                      background: selected ? 'var(--lk-accent)' : 'var(--lk-bg-2)',
                      color: selected ? '#fff' : 'var(--lk-fg-2)',
                      border: `1px solid ${selected ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                      cursor: 'pointer',
                      fontSize: 15,
                      fontFamily: 'var(--lk-ff-mono)',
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
            {models.slice(0, 4).map((m) => {
              const selected = m.id === selectedModelId;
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
                  }}
                >
                  <input type="radio" name="model" defaultChecked={selected} style={{ accentColor: 'var(--lk-accent)' }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontWeight: 600, fontSize: 13 }}>{m.name}</span>
                      {m.provider?.name && <Chip style={{ fontSize: 10 }}>{m.provider.name}</Chip>}
                    </div>
                  </div>
                </label>
              );
            })}
            {models.length === 0 && modelsQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando modelos…</div>}
          </div>
        </Card>

        <Card title="Parâmetros" subtitle="Controles finos de geração">
          <Slider label="Temperatura" value={temperature} max={1} step={0.05} help="Mais alto = mais criativo." />
          <Slider label="Top P" value={topP} max={1} step={0.01} help="Nucleus sampling." />
          <Slider label="Max tokens (output)" value={maxTokens} max={16_000} step={500} format={(v) => v.toLocaleString()} />
          <Slider label="Penalidade de repetição" value={agent.frequencyPenalty ?? 0} min={-2} max={2} step={0.05} />
        </Card>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Card title="Limites & Orçamento" subtitle="Guardrails de custo">
          <Row label="Custo máx / execução">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="lk-mono" style={{ color: 'var(--lk-fg-4)' }}>
                $
              </span>
              <input defaultValue="1.00" style={{ ...inputStyle, width: 80, fontFamily: 'var(--lk-ff-mono)' }} />
            </div>
          </Row>
          <Row label="Tokens máx / execução">
            <input defaultValue="50000" style={{ ...inputStyle, width: 120, fontFamily: 'var(--lk-ff-mono)' }} />
          </Row>
          <Row label="Timeout (s)">
            <input defaultValue="120" style={{ ...inputStyle, width: 80, fontFamily: 'var(--lk-ff-mono)' }} />
          </Row>
        </Card>

        <Card title="Uso (últimos 7 dias)" pad={false}>
          <div style={{ padding: '14px 16px 10px' }}>
            <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: -0.5 }}>—</div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>execuções · dados em breve</div>
          </div>
          {/* Sparkline bars — fixed decorative data until analytics endpoint is available. */}
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, padding: '0 16px 12px', height: 60 }}>
            {SPARKLINE_BARS.map((bar, i) => (
              <div
                key={bar.id}
                style={{
                  flex: 1,
                  height: `${bar.h}%`,
                  background: i > 10 ? 'var(--lk-accent)' : 'var(--lk-border-strong)',
                  borderRadius: 2,
                  minWidth: 4,
                }}
              />
            ))}
          </div>
        </Card>

        <Card title="Usado por" subtitle="Agências que invocam este agente">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {/* TODO(round-4): query agencyRouter.queryAgencies and filter by step.agentId to populate. */}
            <div style={{ color: 'var(--lk-fg-3)', fontSize: 11.5, padding: '6px 8px' }}>Lista de agências que usam este agente será calculada em breve.</div>
          </div>
        </Card>
      </div>
    </div>
  );
}

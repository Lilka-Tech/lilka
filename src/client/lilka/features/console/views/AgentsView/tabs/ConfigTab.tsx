// @ts-nocheck
import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card } from '@/client/lilka/components/molecules/Card';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Row } from '@/client/lilka/components/molecules/Row';
import { Slider } from '@/client/lilka/components/molecules/Slider';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useDebouncedAgentUpdate } from '@/client/lilka/hooks';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { AgentUsageCard } from './AgentUsageCard';
import { AgentUsedByCard } from './AgentUsedByCard';
import { SaveStatusLabel } from './SaveStatusLabel';

export interface ConfigTabProps {
  agent: AgentResponse;
  actions?: {
    saveLabel: string;
    isSaving: boolean;
    saveError?: string | null;
    duplicatePending: boolean;
    duplicateError?: string | null;
    isDeleting: boolean;
    onSave: () => void;
    onDuplicate: () => void;
    onDelete: () => void;
  };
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

const providerDisplayName = (providerName?: string | null) => {
  if (!providerName) return 'Sem provider';
  if (providerName === 'openai-account') return 'OpenAI (assinatura ChatGPT)';
  return providerName;
};

const providerKey = (model: { provider?: { id?: string | null } | null }) => model.provider?.id ?? '__missing-provider';

/**
 * ConfigTab — identity, model, and parameters for an agent. Fields are
 * controlled and persist through `agentRouter.updateAgent` via
 * `useDebouncedAgentUpdate`.
 */
export function ConfigTab({ agent, actions }: ConfigTabProps) {
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const models = modelsQuery.data ?? [];

  const { updateField, status, error, lastSavedAt } = useDebouncedAgentUpdate(agent.id);

  const isAcpType = agent.type === 'acp' || Boolean(agent.acpCommand);

  const [name, setName] = useState(agent.name ?? '');
  const [emoji, setEmoji] = useState(agent.emoji ?? '');
  const [description, setDescription] = useState(agent.description ?? '');
  const [acpCommand, setAcpCommand] = useState(agent.acpCommand ?? '');
  const [acpArgs, setAcpArgs] = useState(agent.acpArgs ?? '');
  const [acpEnv, setAcpEnv] = useState(agent.acpEnv ?? '');
  const [modelId, setModelId] = useState(agent.model?.id);
  const [modelSearch, setModelSearch] = useState('');
  const [hiddenModelProviderIds, setHiddenModelProviderIds] = useState<Set<string>>(() => new Set());
  const [temperature, setTemperature] = useState(agent.temperature ?? 0.7);
  const [topP, setTopP] = useState(agent.topP ?? 0.95);
  const [maxTokens, setMaxTokens] = useState(agent.maxTokens ?? 4096);
  const [frequencyPenalty, setFrequencyPenalty] = useState(agent.frequencyPenalty ?? 0);

  // Resync local state if the agent id changes (swapping agents in the panel)
  useEffect(() => {
    setName(agent.name ?? '');
    setEmoji(agent.emoji ?? '');
    setDescription(agent.description ?? '');
    setAcpCommand(agent.acpCommand ?? '');
    setAcpArgs(agent.acpArgs ?? '');
    setAcpEnv(agent.acpEnv ?? '');
    setModelId(agent.model?.id);
    setTemperature(agent.temperature ?? 0.7);
    setTopP(agent.topP ?? 0.95);
    setMaxTokens(agent.maxTokens ?? 4096);
    setFrequencyPenalty(agent.frequencyPenalty ?? 0);
  }, [
    agent.name,
    agent.emoji,
    agent.description,
    agent.acpCommand,
    agent.acpArgs,
    agent.acpEnv,
    agent.model?.id,
    agent.temperature,
    agent.topP,
    agent.maxTokens,
    agent.frequencyPenalty,
  ]);

  const modelProviderFilters = useMemo(() => {
    const sortedModels = models
      .map((model, index) => ({ model, index }))
      .sort((left, right) => {
        const leftProvider = providerDisplayName(left.model.provider?.name);
        const rightProvider = providerDisplayName(right.model.provider?.name);
        const providerComparison = leftProvider.localeCompare(rightProvider, undefined, { sensitivity: 'base' });
        if (providerComparison !== 0) return providerComparison;
        return left.index - right.index;
      });

    return sortedModels.reduce((providers, { model }) => {
      const key = providerKey(model);
      const current = providers.find((provider) => provider.key === key);
      if (current) {
        current.count += 1;
        return providers;
      }
      providers.push({ key, label: providerDisplayName(model.provider?.name), count: 1 });
      return providers;
    }, []);
  }, [models]);

  const filteredModels = useMemo(() => {
    const query = modelSearch.trim().toLowerCase();
    return models.filter((model) => {
      if (hiddenModelProviderIds.has(providerKey(model))) return false;
      if (!query) return true;
      const providerName = model.provider?.name ?? '';
      return `${model.name} ${providerName} ${providerDisplayName(providerName)}`.toLowerCase().includes(query);
    });
  }, [hiddenModelProviderIds, modelSearch, models]);

  const groupedModels = useMemo(() => {
    const sortedModels = filteredModels
      .map((model, index) => ({ model, index }))
      .sort((left, right) => {
        const leftProvider = providerDisplayName(left.model.provider?.name);
        const rightProvider = providerDisplayName(right.model.provider?.name);
        const providerComparison = leftProvider.localeCompare(rightProvider, undefined, { sensitivity: 'base' });
        if (providerComparison !== 0) return providerComparison;

        const modelComparison = left.model.name.localeCompare(right.model.name, undefined, { sensitivity: 'base' });
        if (modelComparison !== 0) return modelComparison;

        return left.index - right.index;
      });

    return sortedModels.reduce((groups, { model }) => {
      const key = model.provider?.id ?? '__missing-provider';
      const label = providerDisplayName(model.provider?.name);
      const current = groups.at(-1);
      if (current?.key === key) {
        current.models.push(model);
        return groups;
      }
      groups.push({ key, label, models: [model] });
      return groups;
    }, []);
  }, [filteredModels]);

  const selectModel = (id: string) => {
    setModelId(id);
    updateField('modelId', id);
  };

  const moveModelSelection = (direction: 1 | -1) => {
    if (filteredModels.length === 0) return;
    const currentIndex = filteredModels.findIndex((model) => model.id === modelId);
    const nextIndex = currentIndex === -1 ? 0 : (currentIndex + direction + filteredModels.length) % filteredModels.length;
    selectModel(filteredModels[nextIndex].id);
  };

  const setProviderVisible = (providerId: string, visible: boolean) => {
    setHiddenModelProviderIds((current) => {
      const next = new Set(current);
      if (visible) next.delete(providerId);
      else next.add(providerId);
      return next;
    });
  };

  const showAllModelProviders = () => setHiddenModelProviderIds(new Set());

  const hideAllModelProviders = () => setHiddenModelProviderIds(new Set(modelProviderFilters.map((provider) => provider.key)));

  return (
    <div style={rootStyle}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
        <Card
          title="Identidade"
          subtitle="Como o agente aparece para outras agências e no Marketplace"
          right={<SaveStatusLabel status={status} error={error} lastSavedAt={lastSavedAt} />}
        >
          <Row label="Nome">
            <input
              aria-label="Nome do agente"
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <EntityIdentityBadge kind="agent" name={name} emoji={emoji} size="md" />
              <input
                aria-label="Emoji do agente"
                value={emoji}
                onChange={(e) => {
                  setEmoji(e.target.value);
                  updateField('emoji', e.target.value.trim() || null);
                }}
                placeholder="Emoji opcional"
                maxLength={16}
                style={{ ...inputStyle, maxWidth: 180 }}
              />
            </div>
          </Row>
        </Card>

        {isAcpType ? (
          <Card title="Comando ACP" subtitle="Configuração do processo externo (stdin/stdout)">
            <InlineStatus compact>
              Prompt, memória, ferramentas, MCPs e demais capacidades são configurados pelo próprio agente executado via ACP. Lilka apenas inicia o processo e
              envia a solicitação ao protocolo.
            </InlineStatus>
            <Row label="Comando">
              <input
                aria-label="Comando de execução"
                value={acpCommand}
                onChange={(e) => {
                  setAcpCommand(e.target.value);
                  updateField('acpCommand', e.target.value.trim() || null);
                }}
                placeholder="Ex.: kiro-cli chat"
                style={inputStyle}
              />
            </Row>
            <Row label="Argumentos (JSON)">
              <input
                aria-label="Argumentos do processo"
                value={acpArgs}
                onChange={(e) => {
                  setAcpArgs(e.target.value);
                  updateField('acpArgs', e.target.value.trim() || null);
                }}
                placeholder='Ex.: ["--model", "sonnet"]'
                style={inputStyle}
              />
            </Row>
            <Row label="Variáveis de ambiente (JSON)">
              <input
                aria-label="Variáveis de ambiente"
                value={acpEnv}
                onChange={(e) => {
                  setAcpEnv(e.target.value);
                  updateField('acpEnv', e.target.value.trim() || null);
                }}
                placeholder='Ex.: {"API_KEY": "sk-..."}'
                style={inputStyle}
              />
            </Row>
          </Card>
        ) : (
          <>
            <Card title="Modelo" subtitle="Família e variante de LLM usadas por este agente">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ position: 'relative' }}>
                  <input
                    aria-label="Buscar modelo do agente"
                    value={modelSearch}
                    onChange={(e) => setModelSearch(e.target.value)}
                    placeholder="Buscar por modelo ou provedor..."
                    style={{ ...inputStyle, paddingLeft: 10 }}
                  />
                </div>
                {modelProviderFilters.length > 1 ? (
                  <fieldset
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      padding: 10,
                      border: '1px solid var(--lk-border)',
                      borderRadius: 8,
                      background: 'var(--lk-bg-2)',
                      minWidth: 0,
                      minInlineSize: 0,
                      margin: 0,
                    }}
                  >
                    <legend style={{ padding: '0 4px', fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>Providers visíveis</legend>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
                      <div style={{ flex: '1 1 160px', minWidth: 0 }}>
                        <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', lineHeight: 1.35 }}>Oculte providers que não quer ver nesta seleção.</div>
                      </div>
                      <Button variant="ghost" size="sm" disabled={hiddenModelProviderIds.size === 0} onClick={showAllModelProviders}>
                        Mostrar todos
                      </Button>
                      <Button variant="ghost" size="sm" disabled={hiddenModelProviderIds.size >= modelProviderFilters.length} onClick={hideAllModelProviders}>
                        Ocultar todos
                      </Button>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, minWidth: 0 }}>
                      {modelProviderFilters.map((provider) => {
                        const visible = !hiddenModelProviderIds.has(provider.key);
                        return (
                          <div
                            key={provider.key}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '2px 8px 2px 2px',
                              border: '1px solid var(--lk-border)',
                              borderRadius: 8,
                              background: visible ? 'var(--lk-panel)' : 'var(--lk-bg-3)',
                              minWidth: 0,
                              maxWidth: '100%',
                            }}
                          >
                            <Toggle
                              on={visible}
                              onChange={(next) => setProviderVisible(provider.key, next)}
                              ariaLabel={`${visible ? 'Ocultar' : 'Mostrar'} provider ${provider.label}`}
                            />
                            <span
                              title={provider.label}
                              style={{
                                minWidth: 0,
                                maxWidth: 180,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                fontSize: 11.5,
                                fontWeight: 600,
                                color: 'var(--lk-fg)',
                              }}
                            >
                              {provider.label}
                            </span>
                            <Chip className="lk-mono">{provider.count}</Chip>
                          </div>
                        );
                      })}
                    </div>
                  </fieldset>
                ) : null}
                <div
                  role="radiogroup"
                  aria-label="Modelo do agente"
                  style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 320, overflowY: 'auto', paddingRight: 2 }}
                >
                  {groupedModels.map((group) => (
                    <div key={group.key} style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 2px 0', minWidth: 0 }}>
                        <Icon name="Model" size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
                        <span
                          title={group.label}
                          style={{ flex: 1, minWidth: 0, fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)', overflowWrap: 'anywhere' }}
                        >
                          {group.label}
                        </span>
                        <Chip className="lk-mono">{group.models.length}</Chip>
                      </div>
                      {group.models.map((m) => {
                        const selected = m.id === modelId;
                        const displayProviderName = providerDisplayName(m.provider?.name);
                        return (
                          // biome-ignore lint/a11y/useSemanticElements: option cards are buttons with radio state for a larger accessible target
                          <button
                            key={m.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            aria-label={`${m.name}, ${displayProviderName}`}
                            onClick={() => selectModel(m.id)}
                            onKeyDown={(event) => {
                              if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                                event.preventDefault();
                                moveModelSelection(1);
                              }
                              if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                                event.preventDefault();
                                moveModelSelection(-1);
                              }
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                              padding: 12,
                              minHeight: 52,
                              background: selected ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
                              border: `1px solid ${selected ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                              borderRadius: 8,
                              cursor: 'pointer',
                              minWidth: 0,
                              width: '100%',
                              color: 'var(--lk-fg)',
                              textAlign: 'left',
                              font: 'inherit',
                            }}
                          >
                            <span
                              aria-hidden="true"
                              style={{
                                width: 16,
                                height: 16,
                                borderRadius: '999px',
                                border: `1px solid ${selected ? 'var(--lk-accent)' : 'var(--lk-border-strong)'}`,
                                background: selected ? 'var(--lk-accent)' : 'var(--lk-panel)',
                                boxShadow: selected ? 'inset 0 0 0 4px var(--lk-accent-soft)' : 'none',
                                flex: '0 0 auto',
                              }}
                            />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                                <span
                                  title={m.name}
                                  style={{
                                    fontWeight: 600,
                                    fontSize: 13,
                                    minWidth: 0,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {m.name}
                                </span>
                                <Chip
                                  style={{
                                    flex: '0 1 auto',
                                    maxWidth: '45%',
                                    minWidth: 0,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                    fontSize: 10,
                                  }}
                                  title={displayProviderName}
                                >
                                  {displayProviderName}
                                </Chip>
                              </div>
                              <div
                                className="lk-mono"
                                style={{
                                  marginTop: 3,
                                  fontSize: 10.5,
                                  color: 'var(--lk-fg-3)',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {m.supportsTools ? 'usa ferramentas' : 'sem ferramentas'} · {m.supportsStreaming ? 'com streaming' : 'sem streaming'}
                                {m.contextWindow ? ` · ${m.contextWindow.toLocaleString()} ctx` : ''}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
                {models.length === 0 && modelsQuery.isLoading && <InlineStatus compact>Carregando modelos disponíveis para este agente.</InlineStatus>}
                {!modelsQuery.isLoading && models.length > 0 && filteredModels.length === 0 && (
                  <EmptyState
                    icon="Search"
                    title="Nenhum modelo corresponde à busca"
                    description={`Não encontramos modelos ou provedores para "${modelSearch.trim()}". Limpe a busca ou tente outro nome de modelo.`}
                    density="inline"
                    actions={[{ label: 'Limpar busca', variant: 'secondary', onClick: () => setModelSearch('') }]}
                  />
                )}
                {!modelsQuery.isLoading && models.length === 0 && (
                  <EmptyState
                    icon="Model"
                    title="Nenhum modelo cadastrado"
                    description="Cadastre um modelo em AI antes de selecionar a família e a variante deste agente."
                    density="inline"
                  />
                )}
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
                label="Máximo de tokens na resposta"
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
          </>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
        {actions && (
          <Card title="Ações" subtitle="Operações administrativas deste agente">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Icon name="Check" size="sm" />}
                disabled={actions.isSaving}
                title={actions.saveError ?? 'Salva as alterações pendentes desta aba'}
                onClick={actions.onSave}
              >
                {actions.saveLabel}
              </Button>
              <Button
                size="sm"
                leftIcon={<Icon name="Copy" size="sm" />}
                disabled={actions.duplicatePending}
                title={actions.duplicateError ?? 'Cria uma cópia editável deste agente'}
                onClick={actions.onDuplicate}
              >
                {actions.duplicatePending ? 'Duplicando agente...' : 'Duplicar agente'}
              </Button>
              <Button size="sm" leftIcon={<Icon name="Trash" size="sm" />} disabled={actions.isDeleting} title="Excluir agente" onClick={actions.onDelete}>
                {actions.isDeleting ? 'Excluindo agente...' : 'Excluir agente'}
              </Button>
            </div>
          </Card>
        )}
        <AgentUsageCard agentId={agent.id} />
        <AgentUsedByCard agentId={agent.id} />
      </div>
    </div>
  );
}

import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Row } from '@/client/lilka/components/molecules/Row';
import { Slider } from '@/client/lilka/components/molecules/Slider';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useDebouncedAgentUpdate } from '@/client/lilka/hooks';
import { consoleSectionPath } from '@/client/lilka/layouts/ConsoleSidebar';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentUsageCard } from './AgentUsageCard';
import { AgentUsedByCard } from './AgentUsedByCard';
import { SaveStatusLabel } from './SaveStatusLabel';

export interface ConfigTabProps {
  agent: AgentResponse;
  actions?: {
    saveLabel: string;
    isSaving: boolean;
    saveError?: string | null;
    isDeleting: boolean;
    onSave: () => void;
    onDelete: () => void;
  };
}

const rootStyle: CSSProperties = {
  padding: '20px clamp(16px, 4vw, 28px)',
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
  minWidth: 0,
  maxWidth: 820,
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

const tabSectionsCss = `
.lk-agent-tab-sections > * {
  flex-shrink: 0;
  min-width: 0;
}
`;

const providerDisplayName = (providerName?: string | null) => {
  if (!providerName) return 'Sem provider';
  if (providerName === 'openai-account') return 'OpenAI (assinatura ChatGPT)';
  return providerName;
};

const providerKey = (model: { provider?: { id?: string | null } | null }) => model.provider?.id ?? '__missing-provider';

const contextStrategyOptions = [
  {
    value: AgentContextStrategy.SLIDING_WINDOW,
    label: 'Sliding window',
    description: 'Remove as mensagens mais antigas quando a janela enche.',
  },
  {
    value: AgentContextStrategy.COMPACTION,
    label: 'Compactação',
    description: 'Resume o histórico antigo e mantém as mensagens recentes.',
  },
];

/**
 * ConfigTab — identity, execution backends, and parameters for an agent.
 * Fields are controlled and persist through `agentRouter.updateAgent` via
 * `useDebouncedAgentUpdate`.
 */
interface ModelItem {
  id: string;
  name: string;
  supportsTools?: boolean | null;
  supportsStreaming?: boolean | null;
  contextWindow?: number | null;
  provider?: { id?: string | null; name?: string | null } | null;
  [k: string]: unknown;
}

type ExecutionSequenceEntry =
  | { type: 'acp'; id: string; name: string; command: string }
  | { type: 'model'; id: string; name: string; provider: { id: string; name: string } | null };

export function ConfigTab({ agent, actions }: ConfigTabProps) {
  const navigate = useNavigate();
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const models = (modelsQuery.data ?? []) as ModelItem[];

  const acpProvidersQuery = trpc.acpRouter.queryAcpProviders.useQuery();
  const acpProviders = (acpProvidersQuery.data ?? []) as Array<{
    id: string;
    name: string;
    command: string;
    args?: string[];
    envData?: Record<string, string>;
  }>;

  const { updateField, status, error, lastSavedAt } = useDebouncedAgentUpdate(agent.id);
  const knowledgeLabsQuery = trpc.knowledgeLabsRouter.queryLabs.useQuery(
    { projectId: agent.scopeProjectId as never },
    { enabled: Boolean(agent.scopeProjectId) },
  );
  const systemBehaviorsQuery = trpc.systemBehaviorRouter.querySystemBehaviors.useQuery(agent.scopeProjectId ? { projectId: agent.scopeProjectId } : undefined);
  const compressionEnabled = systemBehaviorsQuery.data?.find((behavior) => behavior.key === 'context-compression')?.enabled !== false;

  const [name, setName] = useState(agent.name ?? '');
  const [emoji, setEmoji] = useState(agent.emoji ?? '');
  const [description, setDescription] = useState(agent.description ?? '');
  const [executionSequence, setExecutionSequence] = useState<ExecutionSequenceEntry[]>(() => agent.executionSequence ?? []);
  const [addMode, setAddMode] = useState<'none' | 'model' | 'acp'>('none');
  const [modelSearch, setModelSearch] = useState('');
  const [hiddenModelProviderIds, setHiddenModelProviderIds] = useState<Set<string>>(() => new Set());
  const [temperature, setTemperature] = useState(agent.temperature ?? 0.7);
  const [topP, setTopP] = useState(agent.topP ?? 0.95);
  const [frequencyPenalty, setFrequencyPenalty] = useState(agent.frequencyPenalty ?? 0);
  const [contextStrategy, setContextStrategy] = useState(agent.contextStrategy ?? AgentContextStrategy.SLIDING_WINDOW);
  const [knowledgeLabIds, setKnowledgeLabIds] = useState<string[]>(agent.knowledgeLabIds ?? []);

  // Resync local state when switching agents (not on every tRPC refetch).
  // Using agent.id as the sole dependency avoids unnecessary resets caused by
  // new array/object references from tRPC cache invalidations.
  // biome-ignore lint/correctness/useExhaustiveDependencies: agent identity intentionally owns the form reset boundary.
  useEffect(() => {
    setName(agent.name ?? '');
    setEmoji(agent.emoji ?? '');
    setDescription(agent.description ?? '');
    setExecutionSequence(agent.executionSequence ?? []);
    setAddMode('none');
    setModelSearch('');
    setTemperature(agent.temperature ?? 0.7);
    setTopP(agent.topP ?? 0.95);
    setFrequencyPenalty(agent.frequencyPenalty ?? 0);
    setContextStrategy(agent.contextStrategy ?? AgentContextStrategy.SLIDING_WINDOW);
    setKnowledgeLabIds(agent.knowledgeLabIds ?? []);
  }, [agent.id]);

  // --- Model filtering logic (reused for "Adicionar Modelo") ---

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

    return sortedModels.reduce(
      (providers, { model }) => {
        const key = providerKey(model);
        const current = providers.find((provider) => provider.key === key);
        if (current) {
          current.count += 1;
          return providers;
        }
        providers.push({ key, label: providerDisplayName(model.provider?.name), count: 1 });
        return providers;
      },
      [] as Array<{ key: string; label: string; count: number }>,
    );
  }, [models]);

  const filteredModels = useMemo(() => {
    const query = modelSearch.trim().toLowerCase();
    return models.filter((model) => {
      if (hiddenModelProviderIds.has(providerKey(model))) return false;
      if (!query) return true;
      const providerName = (model.provider?.name ?? '') as string;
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

    return sortedModels.reduce(
      (groups, { model }) => {
        const key = model.provider?.id ?? '__missing-provider';
        const label = providerDisplayName(model.provider?.name);
        const current = groups.at(-1);
        if (current?.key === key) {
          current.models.push(model);
          return groups;
        }
        groups.push({ key: key as string, label, models: [model] });
        return groups;
      },
      [] as Array<{ key: string; label: string; models: ModelItem[] }>,
    );
  }, [filteredModels]);

  // --- Execution Sequence management ---

  const updateSequence = (next: ExecutionSequenceEntry[]) => {
    setExecutionSequence(next);
    updateField(
      'executionSequence',
      next.map((entry) => ({ type: entry.type, id: entry.id })),
    );
  };

  const removeFromSequence = (index: number) => {
    const next = executionSequence.filter((_, i) => i !== index);
    updateSequence(next);
  };

  const moveInSequence = (index: number, direction: 1 | -1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= executionSequence.length) return;
    const next = [...executionSequence];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    updateSequence(next);
  };

  const addModelToSequence = (model: ModelItem) => {
    const entry: ExecutionSequenceEntry = {
      type: 'model',
      id: model.id,
      name: model.name,
      provider: model.provider?.id && model.provider?.name ? { id: model.provider.id, name: model.provider.name } : null,
    };
    const next = [...executionSequence, entry];
    updateSequence(next);
    setAddMode('none');
    setModelSearch('');
  };

  const addAcpToSequence = (provider: { id: string; name: string; command: string }) => {
    const entry: ExecutionSequenceEntry = {
      type: 'acp',
      id: provider.id,
      name: provider.name,
      command: provider.command,
    };
    const next = [...executionSequence, entry];
    updateSequence(next);
    setAddMode('none');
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
    <div className="lk-agent-tab-sections" style={rootStyle}>
      <style>{tabSectionsCss}</style>
      <CollapsibleCard
        defaultExpanded
        title="Identidade"
        subtitle="Nome, descrição e avatar visíveis no Workshop e no Harness"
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
      </CollapsibleCard>

      {/* Unified execution backends section */}
      <CollapsibleCard defaultExpanded title="Backends de execução" subtitle="Lista ordenada de backends (ACP e LLM) usados por este agente">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Current execution sequence list */}
          {executionSequence.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {executionSequence.map((entry, index) => (
                <div
                  key={`${entry.type}-${entry.id}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    minHeight: 40,
                    padding: '6px 8px',
                    border: index === 0 ? '1px solid var(--lk-accent)' : '1px solid var(--lk-border)',
                    borderRadius: 8,
                    background: index === 0 ? 'var(--lk-accent-soft)' : 'var(--lk-panel)',
                    minWidth: 0,
                  }}
                >
                  <Chip className="lk-mono" style={{ fontSize: 10, flexShrink: 0 }}>
                    {entry.type === 'acp' ? 'ACP' : 'LLM'}
                  </Chip>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={entry.name}>
                      {entry.name}
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {entry.type === 'acp' ? entry.command : providerDisplayName(entry.provider?.name)}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    leftIcon={<Icon name="Arrow" size="sm" style={{ transform: 'rotate(-90deg)' }} />}
                    disabled={index === 0}
                    aria-label={`Subir ${entry.name}`}
                    title={`Subir ${entry.name}`}
                    onClick={() => moveInSequence(index, -1)}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    leftIcon={<Icon name="Arrow" size="sm" style={{ transform: 'rotate(90deg)' }} />}
                    disabled={index === executionSequence.length - 1}
                    aria-label={`Descer ${entry.name}`}
                    title={`Descer ${entry.name}`}
                    onClick={() => moveInSequence(index, 1)}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    leftIcon={<Icon name="X" size="sm" />}
                    aria-label={`Remover ${entry.name}`}
                    title={`Remover ${entry.name}`}
                    onClick={() => removeFromSequence(index)}
                  />
                </div>
              ))}
            </div>
          ) : (
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4, padding: '4px 0' }}>
              Nenhum backend configurado. Adicione um modelo LLM ou provedor ACP abaixo.
            </div>
          )}

          {/* Add buttons */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button
              variant={addMode === 'model' ? 'primary' : 'ghost'}
              size="sm"
              leftIcon={<Icon name="Model" size="sm" />}
              onClick={() => setAddMode(addMode === 'model' ? 'none' : 'model')}
            >
              Adicionar Modelo
            </Button>
            <Button
              variant={addMode === 'acp' ? 'primary' : 'ghost'}
              size="sm"
              leftIcon={<Icon name="Settings" size="sm" />}
              onClick={() => setAddMode(addMode === 'acp' ? 'none' : 'acp')}
            >
              Adicionar ACP
            </Button>
          </div>

          {/* Model selector panel */}
          {addMode === 'model' && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: 10,
                border: '1px solid var(--lk-border)',
                borderRadius: 8,
                background: 'var(--lk-bg-2)',
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>Selecione um modelo para adicionar à sequência</div>
              <div style={{ position: 'relative' }}>
                <input
                  aria-label="Buscar modelo"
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
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 2, maxHeight: 320, overflowY: 'auto' }}>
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
                      const alreadyInSequence = executionSequence.some((e) => e.type === 'model' && e.id === m.id);
                      const displayProviderName = providerDisplayName(m.provider?.name);
                      return (
                        <div
                          key={m.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            padding: 8,
                            minHeight: 48,
                            background: alreadyInSequence ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
                            border: `1px solid ${alreadyInSequence ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                            borderRadius: 8,
                            minWidth: 0,
                            width: '100%',
                          }}
                        >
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
                          <Button
                            variant={alreadyInSequence ? 'ghost' : 'primary'}
                            size="sm"
                            leftIcon={<Icon name={alreadyInSequence ? 'Check' : 'Plus'} size="sm" />}
                            disabled={alreadyInSequence}
                            title={alreadyInSequence ? 'Já adicionado à sequência' : 'Adicionar à sequência'}
                            onClick={() => addModelToSequence(m)}
                          >
                            {alreadyInSequence ? 'Adicionado' : 'Adicionar'}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              {models.length === 0 && modelsQuery.isLoading && <InlineStatus compact>Carregando modelos disponíveis.</InlineStatus>}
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
          )}

          {/* ACP selector panel */}
          {addMode === 'acp' && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: 10,
                border: '1px solid var(--lk-border)',
                borderRadius: 8,
                background: 'var(--lk-bg-2)',
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>Selecione um provedor ACP para adicionar à sequência</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {acpProviders.map((provider) => {
                  const alreadyInSequence = executionSequence.some((e) => e.type === 'acp' && e.id === provider.id);
                  return (
                    <div
                      key={provider.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '6px 8px',
                        borderRadius: 8,
                        border: alreadyInSequence ? '1px solid var(--lk-accent)' : '1px solid var(--lk-border)',
                        background: alreadyInSequence ? 'var(--lk-accent-soft)' : 'transparent',
                        minWidth: 0,
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{provider.name}</div>
                        <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {provider.command}
                        </div>
                      </div>
                      <Button
                        variant={alreadyInSequence ? 'ghost' : 'primary'}
                        size="sm"
                        leftIcon={<Icon name={alreadyInSequence ? 'Check' : 'Plus'} size="sm" />}
                        disabled={alreadyInSequence}
                        title={alreadyInSequence ? 'Já adicionado à sequência' : 'Adicionar à sequência'}
                        onClick={() => addAcpToSequence(provider)}
                      >
                        {alreadyInSequence ? 'Adicionado' : 'Adicionar'}
                      </Button>
                    </div>
                  );
                })}
                {acpProviders.length === 0 && (
                  <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', padding: '8px 0', textAlign: 'center' }}>
                    Nenhum provedor ACP cadastrado. Crie um na tela de ACPs.
                  </div>
                )}
              </div>
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<Icon name="Settings" size="sm" />}
                onClick={() => navigate(consoleSectionPath('acp'))}
                style={{ alignSelf: 'flex-start' }}
              >
                Gerenciar ACPs
              </Button>
            </div>
          )}
        </div>
      </CollapsibleCard>

      <CollapsibleCard defaultExpanded title="Parâmetros" subtitle="Controles finos de geração">
        <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4, marginBottom: 8 }}>
          Aplicável apenas quando o backend ativo for um modelo LLM.
        </div>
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
      </CollapsibleCard>

      <CollapsibleCard defaultExpanded title="Contexto" subtitle="Estratégia usada quando a conversa chega perto do limite">
        {!compressionEnabled ? (
          <InlineStatus tone="warning">Compaction indisponível: desativada no Intelligence. Este agente usa sliding window em runtime.</InlineStatus>
        ) : null}
        <div style={{ display: 'grid', gap: 8 }}>
          {contextStrategyOptions.map((option) => {
            const selected = contextStrategy === option.value;
            const disabled = option.value === AgentContextStrategy.COMPACTION && !compressionEnabled;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={selected}
                disabled={disabled}
                onClick={() => {
                  setContextStrategy(option.value);
                  updateField('contextStrategy', option.value);
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  border: `1px solid ${selected ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                  background: selected ? 'color-mix(in srgb, var(--lk-accent) 12%, var(--lk-bg-2))' : 'var(--lk-bg-2)',
                  color: 'var(--lk-fg)',
                  borderRadius: 8,
                  padding: '10px 12px',
                  display: 'grid',
                  gap: 4,
                  cursor: disabled ? 'not-allowed' : 'pointer',
                  opacity: disabled ? 0.55 : 1,
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 700 }}>{option.label}</span>
                <span style={{ fontSize: 11.5, color: 'var(--lk-fg-2)', lineHeight: 1.4 }}>{option.description}</span>
              </button>
            );
          })}
        </div>
      </CollapsibleCard>

      <CollapsibleCard defaultExpanded title="Knowledge Labs" subtitle="Fontes priorizadas automaticamente no contexto deste agente">
        {!agent.scopeProjectId ? (
          <InlineStatus tone="warning">Defina este agente como pertencente a um projeto para vincular Knowledge Labs.</InlineStatus>
        ) : knowledgeLabsQuery.isLoading ? (
          <InlineStatus>Carregando Knowledge Labs...</InlineStatus>
        ) : (knowledgeLabsQuery.data ?? []).length === 0 ? (
          <EmptyState icon="Sparkles" title="Nenhum Knowledge Lab" description="Crie um Knowledge Lab neste projeto antes de vinculá-lo." density="panel" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(knowledgeLabsQuery.data ?? []).map((lab) => {
              const selected = knowledgeLabIds.includes(lab.id);
              return (
                <label
                  key={lab.id}
                  style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: 10, border: '1px solid var(--lk-border)', borderRadius: 8 }}
                >
                  <input
                    type="checkbox"
                    checked={selected}
                    onChange={() => {
                      const next = selected ? knowledgeLabIds.filter((id) => id !== lab.id) : [...knowledgeLabIds, lab.id];
                      setKnowledgeLabIds(next);
                      updateField('knowledgeLabIds', next as never);
                    }}
                  />
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 12, fontWeight: 700 }}>{lab.name}</span>
                    <span style={{ display: 'block', fontSize: 10.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>
                      {lab.description || 'Sem descrição'} · {lab.sourceCount} fontes · retrieval automático
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </CollapsibleCard>

      {actions && (
        <CollapsibleCard defaultExpanded title="Ações" subtitle="Operações administrativas deste agente">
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
            <Button size="sm" leftIcon={<Icon name="Trash" size="sm" />} disabled={actions.isDeleting} title="Excluir agente" onClick={actions.onDelete}>
              {actions.isDeleting ? 'Excluindo agente...' : 'Excluir agente'}
            </Button>
          </div>
        </CollapsibleCard>
      )}
      <AgentUsageCard agentId={agent.id} />
      <AgentUsedByCard agentId={agent.id} />
    </div>
  );
}

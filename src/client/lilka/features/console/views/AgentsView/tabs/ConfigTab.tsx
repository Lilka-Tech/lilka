import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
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
import { isAcpAgent } from '@/client/lilka/features/agents/agentPresentation';
import { useDebouncedAgentUpdate } from '@/client/lilka/hooks';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { AcpDiscoveryResultResponse } from '@/server/lilka/messages/inbound/dtos/acp-provider.dto';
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

const normalizeFallbackModelIds = (ids: Array<string | null | undefined>, primaryModelId?: string | null) => {
  const seen = new Set<string>();
  return ids.flatMap((id) => {
    if (!id || id === primaryModelId || seen.has(id)) return [];
    seen.add(id);
    return [id];
  });
};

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
 * ConfigTab — identity, model, and parameters for an agent. Fields are
 * controlled and persist through `agentRouter.updateAgent` via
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

export function ConfigTab({ agent, actions }: ConfigTabProps) {
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const models = (modelsQuery.data ?? []) as ModelItem[];

  const { updateField, status, error, lastSavedAt } = useDebouncedAgentUpdate(agent.id);

  const isAcpType = isAcpAgent(agent);
  // Driven manually through the plain `trpcClient` (not `useMutation`) — the ACP discovery
  // handshake routinely takes multiple seconds (it spawns a real external process), and the
  // React Query mutation wrapper for this specific long-running call never settles its
  // isPending/data state in this app's client setup, even though the request itself completes
  // successfully server-side and through the plain tRPC client. Manual state sidesteps that.
  const [acpDiscoveryState, setAcpDiscoveryState] = useState<{
    isPending: boolean;
    isError: boolean;
    error: string | null;
    data: AcpDiscoveryResultResponse | null;
  }>({ isPending: false, isError: false, error: null, data: null });
  const discoveredAcpOptionsForRef = useRef<string | null>(null);

  const [name, setName] = useState(agent.name ?? '');
  const [emoji, setEmoji] = useState(agent.emoji ?? '');
  const [description, setDescription] = useState(agent.description ?? '');
  const [systemPrompt, setSystemPrompt] = useState(agent.systemPrompt ?? '');
  const [acpCommand, setAcpCommand] = useState(agent.acpCommand ?? '');
  const [acpArgs, setAcpArgs] = useState(agent.acpArgs ?? '');
  const [acpEnv, setAcpEnv] = useState(agent.acpEnv ?? '');
  const [modelId, setModelId] = useState(agent.model?.id as string | undefined);
  const [fallbackModelIds, setFallbackModelIds] = useState(() =>
    normalizeFallbackModelIds(
      (agent.fallbackModels?.map((model) => model.id) ?? agent.fallbackModelIds ?? []) as string[],
      agent.model?.id as string | undefined,
    ),
  );
  const [modelSearch, setModelSearch] = useState('');
  const [hiddenModelProviderIds, setHiddenModelProviderIds] = useState<Set<string>>(() => new Set());
  const [temperature, setTemperature] = useState(agent.temperature ?? 0.7);
  const [topP, setTopP] = useState(agent.topP ?? 0.95);
  const [frequencyPenalty, setFrequencyPenalty] = useState(agent.frequencyPenalty ?? 0);
  const [contextStrategy, setContextStrategy] = useState(agent.contextStrategy ?? AgentContextStrategy.SLIDING_WINDOW);
  const [acpOptions, setAcpOptions] = useState<Record<string, unknown>>(() => (agent.acpOptions as Record<string, unknown> | null) ?? {});

  // Resync local state if the agent id changes (swapping agents in the panel)
  useEffect(() => {
    setName(agent.name ?? '');
    setEmoji(agent.emoji ?? '');
    setDescription(agent.description ?? '');
    setSystemPrompt(agent.systemPrompt ?? '');
    setAcpCommand(agent.acpCommand ?? '');
    setAcpArgs(agent.acpArgs ?? '');
    setAcpEnv(agent.acpEnv ?? '');
    setModelId(agent.model?.id as string | undefined);
    setFallbackModelIds(
      normalizeFallbackModelIds(
        (agent.fallbackModels?.map((model) => model.id) ?? agent.fallbackModelIds ?? []) as string[],
        agent.model?.id as string | undefined,
      ),
    );
    setTemperature(agent.temperature ?? 0.7);
    setTopP(agent.topP ?? 0.95);
    setFrequencyPenalty(agent.frequencyPenalty ?? 0);
    setContextStrategy(agent.contextStrategy ?? AgentContextStrategy.SLIDING_WINDOW);
    setAcpOptions((agent.acpOptions as Record<string, unknown> | null) ?? {});
  }, [
    agent.name,
    agent.emoji,
    agent.description,
    agent.systemPrompt,
    agent.acpCommand,
    agent.acpArgs,
    agent.acpEnv,
    agent.acpOptions,
    agent.model?.id,
    agent.fallbackModelIds,
    agent.fallbackModels,
    agent.temperature,
    agent.topP,
    agent.frequencyPenalty,
    agent.contextStrategy,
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

  const modelById = useMemo(() => {
    const entries = [...models, ...(agent.model ? [agent.model as ModelItem] : []), ...((agent.fallbackModels ?? []) as ModelItem[])].map(
      (model) => [model.id, model] as const,
    );
    return new Map<string, ModelItem>(entries);
  }, [agent.fallbackModels, agent.model, models]);

  const selectedPrimaryModel = modelId ? modelById.get(modelId) : undefined;
  const selectedPrimaryLabel = selectedPrimaryModel?.name ?? 'Modelo indisponível';
  const selectedPrimaryProviderLabel = providerDisplayName(selectedPrimaryModel?.provider?.name);

  const updateFallbackModels = (ids: string[], primaryId = modelId) => {
    const next = normalizeFallbackModelIds(ids, primaryId);
    setFallbackModelIds(next);
    updateField('fallbackModelIds', next);
    return next;
  };

  const selectModel = (id: string) => {
    setModelId(id);
    updateField('modelId', id);
    updateFallbackModels(fallbackModelIds, id);
  };

  const toggleFallbackModel = (id: string) => {
    if (id === modelId) return;
    const next = fallbackModelIds.includes(id) ? fallbackModelIds.filter((modelId) => modelId !== id) : [...fallbackModelIds, id];
    updateFallbackModels(next);
  };

  const moveFallbackModel = (id: string, direction: 1 | -1) => {
    const currentIndex = fallbackModelIds.indexOf(id);
    const nextIndex = currentIndex + direction;
    if (currentIndex === -1 || nextIndex < 0 || nextIndex >= fallbackModelIds.length) return;
    const next = [...fallbackModelIds];
    [next[currentIndex], next[nextIndex]] = [next[nextIndex], next[currentIndex]];
    updateFallbackModels(next);
  };

  const moveModelSelection = (direction: 1 | -1) => {
    if (filteredModels.length === 0) return;
    const currentIndex = filteredModels.findIndex((model) => model.id === modelId);
    const nextIndex = currentIndex === -1 ? 0 : (currentIndex + direction + filteredModels.length) % filteredModels.length;
    selectModel(filteredModels[nextIndex].id as string);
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

  const runAcpDiscovery = () => {
    const trimmedCommand = acpCommand.trim();
    if (!trimmedCommand) return;
    setAcpDiscoveryState({ isPending: true, isError: false, error: null, data: null });
    trpcClient.acpProviderRouter.discoverOptions
      .mutate({ acpCommand: trimmedCommand, acpArgs: acpArgs.trim() || null, acpEnv: acpEnv.trim() || null })
      .then((data) => setAcpDiscoveryState({ isPending: false, isError: false, error: null, data }))
      .catch((err: unknown) =>
        setAcpDiscoveryState({
          isPending: false,
          isError: true,
          error: err instanceof Error ? err.message : String(err),
          data: null,
        }),
      );
  };

  // Auto-discover once per agent (not on every keystroke) so the dynamic dropdowns below are
  // populated without requiring a manual click when opening an already-configured ACP agent.
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentionally scoped to agent identity, not every keystroke in acpCommand/acpArgs/acpEnv
  useEffect(() => {
    if (!isAcpType) return;
    if (discoveredAcpOptionsForRef.current === agent.id) return;
    discoveredAcpOptionsForRef.current = agent.id;
    runAcpDiscovery();
  }, [agent.id, isAcpType]);

  const updateAcpOption = (fieldId: string, value: unknown) => {
    const next = { ...acpOptions, [fieldId]: value };
    setAcpOptions(next);
    updateField('acpOptions', next);
  };

  const acpDiscovery = acpDiscoveryState.data;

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
          <Card title="Execução ACP" subtitle="Processo externo — o modelo e o prompt principal ficam no agente ACP, não no Lilka">
            <InlineStatus compact>
              O agente ACP usa seu próprio system prompt internamente. As instruções abaixo são injetadas como preâmbulo na primeira mensagem enviada a ele (já
              que o protocolo ACP não expõe um canal de system prompt customizado). As ferramentas de Filesystem/Git/Shell selecionadas na aba de capacidades
              controlam quais permissões (<code>fs</code>, <code>terminal</code>) são concedidas ao processo externo via protocolo ACP.
            </InlineStatus>
            <Row label="Instruções (system prompt)">
              <textarea
                aria-label="Instruções do agente ACP"
                rows={4}
                style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5, minHeight: 100, height: 'auto', padding: '10px 12px' }}
                value={systemPrompt}
                placeholder="Ex.: Instruções injetadas como preâmbulo antes do prompt do usuário."
                onChange={(e) => {
                  setSystemPrompt(e.target.value);
                  updateField('systemPrompt', e.target.value.trim() || null);
                }}
              />
            </Row>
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
        ) : null}

        {isAcpType ? (
          <Card
            title="Opções do ACP"
            subtitle="Modelo/modo do próprio processo ACP — distinto do seletor de modelo do Lilka, e visível só nesta tela de edição"
          >
            <InlineStatus compact>
              Estas opções são descobertas via o handshake ACP (<code>initialize</code> + <code>session/new</code>) do processo configurado acima. Elas nunca
              aparecem no seletor de agente do chat — só aqui, na edição.
            </InlineStatus>
            <Row label="Descoberta">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<Icon name="Refresh" size="sm" />}
                  disabled={!acpCommand.trim() || acpDiscoveryState.isPending}
                  onClick={runAcpDiscovery}
                >
                  {acpDiscoveryState.isPending ? 'Descobrindo opções…' : 'Descobrir opções do ACP'}
                </Button>
              </div>
            </Row>
            {acpDiscoveryState.isError && (
              <InlineStatus compact tone="error">
                Falha ao chamar o processo ACP: {acpDiscoveryState.error ?? 'erro desconhecido'}
              </InlineStatus>
            )}
            {acpDiscovery && !acpDiscovery.ok && (
              <InlineStatus compact tone="error">
                O processo ACP não respondeu corretamente ao handshake: {acpDiscovery.error ?? 'erro desconhecido'}
              </InlineStatus>
            )}
            {acpDiscovery?.ok && acpDiscovery.configOptions.length === 0 && !acpDiscovery.modes && (
              <InlineStatus compact>Este ACP não expôs opções dinâmicas (modo/modelo/etc.) no handshake.</InlineStatus>
            )}
            {acpDiscovery?.ok &&
              acpDiscovery.configOptions.map((option) => {
                const isModelOption = option.category === 'model';
                const label = isModelOption ? `${option.name} (modelo do ACP)` : option.name;
                const savedValue = acpOptions[option.id];
                return (
                  <Row key={option.id} label={label}>
                    {option.type === 'boolean' ? (
                      <Toggle
                        on={Boolean(savedValue ?? option.currentValue)}
                        onChange={(next) => updateAcpOption(option.id, next)}
                        ariaLabel={option.name}
                        helpText={option.description ?? undefined}
                      />
                    ) : (
                      <select
                        aria-label={option.name}
                        value={typeof savedValue === 'string' ? savedValue : ((option.currentValue as string) ?? '')}
                        onChange={(e) => updateAcpOption(option.id, e.target.value)}
                        style={inputStyle}
                      >
                        {(option.options ?? []).map((value) => (
                          <option key={value.value} value={value.value}>
                            {value.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </Row>
                );
              })}
            {acpDiscovery?.ok && acpDiscovery.modes && (
              <Row label="Modo da sessão">
                <select
                  aria-label="Modo da sessão ACP"
                  value={typeof acpOptions.mode === 'string' ? acpOptions.mode : (acpDiscovery.modes.currentModeId ?? '')}
                  onChange={(e) => updateAcpOption('mode', e.target.value)}
                  style={inputStyle}
                >
                  {acpDiscovery.modes.availableModes.map((mode) => (
                    <option key={mode.id} value={mode.id}>
                      {mode.name}
                    </option>
                  ))}
                </select>
              </Row>
            )}
          </Card>
        ) : null}

        {!isAcpType ? (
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <Icon name="Model" size="sm" style={{ color: 'var(--lk-accent)', flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>Modelo em uso</div>
                    </div>
                  </div>
                  {modelId ? (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        minHeight: 36,
                        padding: '6px 8px',
                        border: '1px solid var(--lk-accent)',
                        borderRadius: 8,
                        background: 'var(--lk-accent-soft)',
                        minWidth: 0,
                      }}
                    >
                      <Chip className="lk-mono">LLM</Chip>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{ fontSize: 12, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                          title={selectedPrimaryLabel}
                        >
                          {selectedPrimaryLabel}
                        </div>
                        <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {selectedPrimaryProviderLabel}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4 }}>Nenhum modelo selecionado. Escolha um na lista abaixo.</div>
                  )}
                  {fallbackModelIds.length > 0 ? (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, paddingTop: 2 }}>
                        <Icon name="Branch" size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>Fallbacks em ordem</div>
                        </div>
                        <Chip className="lk-mono">{fallbackModelIds.length}</Chip>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {fallbackModelIds.map((id, index) => {
                          const fallbackModel = modelById.get(id) as ModelItem | undefined;
                          const label = fallbackModel?.name ?? 'Modelo indisponível';
                          const providerLabel = providerDisplayName(fallbackModel?.provider?.name);
                          return (
                            <div
                              key={id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                                minHeight: 36,
                                padding: '6px 8px',
                                border: '1px solid var(--lk-border)',
                                borderRadius: 8,
                                background: 'var(--lk-panel)',
                                minWidth: 0,
                              }}
                            >
                              <Chip className="lk-mono">{index + 1}</Chip>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div
                                  style={{ fontSize: 12, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                  title={label}
                                >
                                  {label}
                                </div>
                                <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {providerLabel}
                                </div>
                              </div>
                              <Button
                                variant="ghost"
                                size="sm"
                                iconOnly
                                leftIcon={<Icon name="Arrow" size="sm" style={{ transform: 'rotate(-90deg)' }} />}
                                disabled={index === 0}
                                aria-label={`Subir fallback ${label}`}
                                title={`Subir fallback ${label}`}
                                onClick={() => moveFallbackModel(id, -1)}
                              />
                              <Button
                                variant="ghost"
                                size="sm"
                                iconOnly
                                leftIcon={<Icon name="Arrow" size="sm" style={{ transform: 'rotate(90deg)' }} />}
                                disabled={index === fallbackModelIds.length - 1}
                                aria-label={`Descer fallback ${label}`}
                                title={`Descer fallback ${label}`}
                                onClick={() => moveFallbackModel(id, 1)}
                              />
                              <Button
                                variant="ghost"
                                size="sm"
                                iconOnly
                                leftIcon={<Icon name="X" size="sm" />}
                                aria-label={`Remover fallback ${label}`}
                                title={`Remover fallback ${label}`}
                                onClick={() => updateFallbackModels(fallbackModelIds.filter((modelId) => modelId !== id))}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </>
                  ) : null}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 320, overflowY: 'auto', paddingRight: 2 }}>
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
                        const fallbackIndex = fallbackModelIds.indexOf(m.id);
                        const isFallback = fallbackIndex !== -1;
                        const displayProviderName = providerDisplayName(m.provider?.name);
                        return (
                          <div
                            key={m.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              padding: 8,
                              minHeight: 58,
                              background: selected ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
                              border: `1px solid ${selected || isFallback ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                              borderRadius: 8,
                              minWidth: 0,
                              width: '100%',
                              color: 'var(--lk-fg)',
                              textAlign: 'left',
                              font: 'inherit',
                            }}
                          >
                            <button
                              type="button"
                              aria-pressed={selected}
                              aria-label={`Usar ${m.name} como modelo primário`}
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
                                flex: 1,
                                minWidth: 0,
                                border: 0,
                                background: 'transparent',
                                color: 'inherit',
                                textAlign: 'left',
                                font: 'inherit',
                                cursor: 'pointer',
                                padding: 4,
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
                                  {isFallback ? <Chip className="lk-mono">fallback {fallbackIndex + 1}</Chip> : null}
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
                            <Button
                              variant={isFallback ? 'primary' : 'ghost'}
                              size="sm"
                              leftIcon={<Icon name={isFallback ? 'Check' : 'Plus'} size="sm" />}
                              disabled={selected}
                              title={selected ? 'O modelo primário não pode ser fallback' : isFallback ? 'Remover dos fallbacks' : 'Adicionar como fallback'}
                              onClick={() => toggleFallbackModel(m.id)}
                            >
                              {isFallback ? `${fallbackIndex + 1}` : 'Fallback'}
                            </Button>
                          </div>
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

            <Card title="Contexto" subtitle="Estratégia usada quando a conversa chega perto do limite">
              <div style={{ display: 'grid', gap: 8 }}>
                {contextStrategyOptions.map((option) => {
                  const selected = contextStrategy === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={selected}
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
                        cursor: 'pointer',
                      }}
                    >
                      <span style={{ fontSize: 13, fontWeight: 700 }}>{option.label}</span>
                      <span style={{ fontSize: 11.5, color: 'var(--lk-fg-2)', lineHeight: 1.4 }}>{option.description}</span>
                    </button>
                  );
                })}
              </div>
            </Card>
          </>
        ) : null}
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

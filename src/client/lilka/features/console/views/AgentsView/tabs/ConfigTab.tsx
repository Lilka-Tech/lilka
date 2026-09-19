import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Row } from '@/client/lilka/components/molecules/Row';
import { Slider } from '@/client/lilka/components/molecules/Slider';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { providerDisplayName } from '@/client/lilka/features/console/modelPresentation';
import { useDebouncedAgentUpdate } from '@/client/lilka/hooks';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { consoleSectionPath } from '@/client/lilka/layouts/ConsoleSidebar';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { createCognitivePreset, resolveCognitivePolicy } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import { resolveExecutionStrategy } from '@/server/lilka/cognitive-runtime/domain/services/execution-strategy';
import { CognitiveEngineRefSchema, type CognitivePolicy } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { isNativeAgentIdentity } from '@/server/shared/types/native-agent-identity';
import { CognitivePolicyEditor } from './CognitivePolicyEditor';
import { KnowledgeLabBindings } from './KnowledgeLabBindings';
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

const providerKey = (model: { provider?: { id?: string | null } | null }) => model.provider?.id ?? '__missing-provider';

const contextStrategyOptions = [
  {
    value: AgentContextStrategy.SLIDING_WINDOW,
    label: 'Sliding window',
    description: uiText('console.removes.the.oldest.messages.when.the.context.window.fills.9c1402'),
  },
  {
    value: AgentContextStrategy.COMPACTION,
    label: uiText('console.compaction.526028'),
    description: uiText('console.summarizes.older.history.and.keeps.recent.messages.949608'),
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

  const decisionModelsQuery = trpc.agentRouter.queryDecisionModels.useQuery();
  const decisionModels = decisionModelsQuery.data ?? [];
  const cognitiveEnginesQuery = trpc.agentRouter.cognitiveEngines.useQuery();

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

  const nativeIdentity = isNativeAgentIdentity(agent);
  const [name, setName] = useState(agent.name ?? '');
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
  const persistedKnowledgeLabIds = [...(agent.knowledgeLabIds ?? [])].sort().join('\0');
  const [injectSkillMarkdown, setInjectSkillMarkdown] = useState<boolean>(agent.injectSkillMarkdown ?? false);
  const [executionStrategy, setExecutionStrategy] = useState<ExecutionStrategy | null>(agent.executionStrategy ?? null);
  const [decisionModelId, setDecisionModelId] = useState<string | null>(agent.decisionModelId ?? null);
  const [decisionMode, setDecisionMode] = useState<DecisionMode>(agent.decisionMode ?? DecisionMode.NONE);
  const [decisionPolicyText, setDecisionPolicyText] = useState<string>(() => JSON.stringify(agent.decisionPolicy ?? {}, null, 2));
  const [decisionPolicyError, setDecisionPolicyError] = useState<string | null>(null);
  const [cognitivePolicy, setCognitivePolicy] = useState<CognitivePolicy | null>(agent.cognitivePolicy ?? null);

  const legacyPolicy = useMemo(() => {
    try {
      const config = {
        executionSequence,
        executionStrategy,
        decisionModelId,
        decisionMode,
        decisionPolicy: agent.decisionPolicy,
        model: typeof agent.model?.id === 'string' ? { id: agent.model.id } : null,
        fallbackModelIds: agent.fallbackModelIds,
        acpProvider: agent.acpProvider,
        fallbackAcpProviderIds: agent.fallbackAcpProviderIds,
        cognitivePolicy: null,
      };
      return {
        resolved: resolveCognitivePolicy(config),
        generationEngines:
          resolveCognitivePolicy({
            ...config,
            executionStrategy: ExecutionStrategy.SYSTEM_2_ONLY,
            decisionModelId: null,
          }).policy.routes.loop?.engines ?? [],
        error: null,
      };
    } catch (error) {
      return { resolved: null, generationEngines: [], error: error instanceof Error ? error.message : uiText('agents.cognitive.invalidLegacy') };
    }
  }, [agent, executionSequence, executionStrategy, decisionModelId, decisionMode]);

  function resetDecisionConfiguration() {
    setExecutionStrategy(agent.executionStrategy ?? null);
    setDecisionModelId(agent.decisionModelId ?? null);
    setDecisionMode(agent.decisionMode ?? DecisionMode.NONE);
    setDecisionPolicyText(JSON.stringify(agent.decisionPolicy ?? {}, null, 2));
    setDecisionPolicyError(null);
    setCognitivePolicy(agent.cognitivePolicy ?? null);
  }

  // Resync local state when switching agents (not on every tRPC refetch).
  // Using agent.id as the sole dependency avoids unnecessary resets caused by
  // new array/object references from tRPC cache invalidations.
  // biome-ignore lint/correctness/useExhaustiveDependencies: agent identity intentionally owns the form reset boundary.
  useEffect(() => {
    setName(agent.name ?? '');
    setDescription(agent.description ?? '');
    setExecutionSequence(agent.executionSequence ?? []);
    setAddMode('none');
    setModelSearch('');
    setTemperature(agent.temperature ?? 0.7);
    setTopP(agent.topP ?? 0.95);
    setFrequencyPenalty(agent.frequencyPenalty ?? 0);
    setContextStrategy(agent.contextStrategy ?? AgentContextStrategy.SLIDING_WINDOW);
    setInjectSkillMarkdown(agent.injectSkillMarkdown ?? false);
    resetDecisionConfiguration();
  }, [agent.id]);

  // The selection is optimistic while saving, then converges to the binding
  // relation returned by the server after invalidation/reload.
  // biome-ignore lint/correctness/useExhaustiveDependencies: stable serialized IDs avoid resets caused by query object identity.
  useEffect(() => {
    setKnowledgeLabIds(agent.knowledgeLabIds ?? []);
  }, [agent.id, agent.scopeProjectId, persistedKnowledgeLabIds]);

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
        title={uiText('components.identity.75d067')}
        subtitle={uiText('console.name.and.description.shown.in.workshop.and.harness.b38d48')}
        right={<SaveStatusLabel status={status} error={error} lastSavedAt={lastSavedAt} />}
      >
        {nativeIdentity ? <InlineStatus>{uiText('console.native.identity.name.type.and.scope.are.protected.execution.97adfe')}</InlineStatus> : null}
        <Row label={uiText('account.name.13030d')}>
          <input
            aria-label={uiText('console.agent.name.b2695a')}
            readOnly={nativeIdentity}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (e.target.value.trim().length > 0) updateField('name', e.target.value);
            }}
            style={inputStyle}
          />
        </Row>
        <Row label={`${uiText('components.description.469768')} (optional)`}>
          <textarea
            rows={2}
            style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5, minHeight: 78, height: 'auto', padding: '10px 12px' }}
            value={description}
            placeholder={uiText('console.e.g.reviews.prs.writes.documentation.and.suggests.tests.6da4ed')}
            onChange={(e) => {
              setDescription(e.target.value);
              updateField('description', e.target.value);
            }}
          />
        </Row>
      </CollapsibleCard>

      {legacyPolicy.resolved ? (
        <CognitivePolicyEditor
          policy={cognitivePolicy}
          effectivePolicy={legacyPolicy.resolved.policy}
          engines={cognitiveEnginesQuery.data ?? []}
          diagnostics={cognitivePolicy ? [] : legacyPolicy.resolved.diagnostics.map((message) => ({ message }))}
          onPresetSelection={(preset) => {
            const configuredDecision =
              cognitivePolicy?.routes.tool_selection?.engines[0] ??
              (cognitivePolicy?.controller === 'closed' ? cognitivePolicy.routes.loop?.engines[0] : undefined) ??
              (decisionModelId ? CognitiveEngineRefSchema.parse({ kind: 'decision', id: decisionModelId }) : undefined);
            const decisionEngine =
              configuredDecision ??
              legacyPolicy.generationEngines.find((ref) =>
                cognitiveEnginesQuery.data?.some(
                  (engine) =>
                    engine.ref.kind === ref.kind &&
                    engine.ref.id === ref.id &&
                    engine.capabilities.includes('selection') &&
                    !engine.capabilities.includes('external_loop'),
                ),
              );
            const descriptor = cognitiveEnginesQuery.data?.find((engine) => engine.ref.kind === decisionEngine?.kind && engine.ref.id === decisionEngine?.id);
            return createCognitivePreset(preset, {
              generationEngines: legacyPolicy.generationEngines,
              decisionEngine,
              decisionSupportsConfidence: descriptor ? descriptor.capabilities.includes('confidence') : undefined,
              decisionPolicy: agent.decisionPolicy,
            });
          }}
          onChange={(next) => {
            setCognitivePolicy(next);
            updateField('cognitivePolicy', next);
          }}
        />
      ) : (
        <InlineStatus tone="error">{legacyPolicy.error}</InlineStatus>
      )}
      {cognitiveEnginesQuery.isLoading ? <InlineStatus compact>{uiText('agents.cognitive.loadingEngines')}</InlineStatus> : null}
      {cognitiveEnginesQuery.isError ? <InlineStatus tone="error">{uiText('agents.cognitive.failedEngines')}</InlineStatus> : null}

      {/* Legacy backend selection remains available when no explicit policy is saved. */}
      {!cognitivePolicy ? (
        <CollapsibleCard
          defaultExpanded
          title={uiText('console.execution.backends.67ce66')}
          subtitle={uiText('console.ordered.list.of.backends.acp.and.llm.used.by.c5dc74')}
        >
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
                      aria-label={uiText('console.move.up.c2044f', { value0: entry.name })}
                      title={uiText('console.move.up.c2044f', { value0: entry.name })}
                      onClick={() => moveInSequence(index, -1)}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      leftIcon={<Icon name="Arrow" size="sm" style={{ transform: 'rotate(90deg)' }} />}
                      disabled={index === executionSequence.length - 1}
                      aria-label={uiText('console.move.down.a11b50', { value0: entry.name })}
                      title={uiText('console.move.down.a11b50', { value0: entry.name })}
                      onClick={() => moveInSequence(index, 1)}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      leftIcon={<Icon name="X" size="sm" />}
                      aria-label={uiText('console.remove.4e5e5e', { value0: entry.name })}
                      title={uiText('console.remove.4e5e5e', { value0: entry.name })}
                      onClick={() => removeFromSequence(index)}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4, padding: '4px 0' }}>
                {uiText('console.no.backend.configured.add.an.llm.model.or.acp.c8506e')}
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
                {uiText('console.add.model.9964af')}
              </Button>
              <Button
                variant={addMode === 'acp' ? 'primary' : 'ghost'}
                size="sm"
                leftIcon={<Icon name="Settings" size="sm" />}
                onClick={() => setAddMode(addMode === 'acp' ? 'none' : 'acp')}
              >
                {uiText('console.add.acp.307c8d')}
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
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>{uiText('console.select.a.model.to.add.to.the.sequence.beeb41')}</div>
                <div style={{ position: 'relative' }}>
                  <input
                    aria-label={uiText('console.search.models.1b5d1c')}
                    value={modelSearch}
                    onChange={(e) => setModelSearch(e.target.value)}
                    placeholder={uiText('console.search.by.model.or.provider.e6966b')}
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
                    <legend style={{ padding: '0 4px', fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>
                      {uiText('console.visible.providers.86c5de')}
                    </legend>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
                      <div style={{ flex: '1 1 160px', minWidth: 0 }}>
                        <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', lineHeight: 1.35 }}>
                          {uiText('console.hide.providers.you.do.not.want.to.see.in.1f0ca7')}
                        </div>
                      </div>
                      <Button variant="ghost" size="sm" disabled={hiddenModelProviderIds.size === 0} onClick={showAllModelProviders}>
                        {uiText('console.show.all.c3c304')}
                      </Button>
                      <Button variant="ghost" size="sm" disabled={hiddenModelProviderIds.size >= modelProviderFilters.length} onClick={hideAllModelProviders}>
                        {uiText('console.hide.all.90fbc0')}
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
                              ariaLabel={`${visible ? uiText('components.hide.4f5841') : uiText('components.show.906dc6')} provider ${provider.label}`}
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
                                {m.supportsTools ? uiText('console.supports.tools.95834d') : uiText('console.no.tools.3d1bef')} ·{' '}
                                {m.supportsStreaming ? uiText('console.streaming.ddc139') : uiText('console.no.streaming.6535f3')}
                                {m.contextWindow ? ` · ${m.contextWindow.toLocaleString(UI_LOCALE)} ctx` : ''}
                              </div>
                            </div>
                            <Button
                              variant={alreadyInSequence ? 'ghost' : 'primary'}
                              size="sm"
                              leftIcon={<Icon name={alreadyInSequence ? 'Check' : 'Plus'} size="sm" />}
                              disabled={alreadyInSequence}
                              title={alreadyInSequence ? uiText('console.already.added.to.the.sequence.0f9d6a') : uiText('console.add.to.sequence.78bac1')}
                              onClick={() => addModelToSequence(m)}
                            >
                              {alreadyInSequence ? uiText('components.added.abe29a') : uiText('console.add.fadcf2')}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
                {models.length === 0 && modelsQuery.isLoading && <InlineStatus compact>{uiText('console.loading.available.models.7421ed')}</InlineStatus>}
                {!modelsQuery.isLoading && models.length > 0 && filteredModels.length === 0 && (
                  <EmptyState
                    icon="Search"
                    title={uiText('console.no.models.match.your.search.10d06b')}
                    description={uiText('console.no.models.or.providers.found.for.clear.the.93b91e', { value0: modelSearch.trim() })}
                    density="inline"
                    actions={[{ label: uiText('console.clear.search.7a08af'), variant: 'secondary', onClick: () => setModelSearch('') }]}
                  />
                )}
                {!modelsQuery.isLoading && models.length === 0 && (
                  <EmptyState
                    icon="Model"
                    title={uiText('console.no.models.configured.a9e583')}
                    description={uiText('console.configure.a.model.in.ai.before.selecting.this.agent.b24204')}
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
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>
                  {uiText('console.select.an.acp.provider.to.add.to.the.sequence.785527')}
                </div>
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
                          <div style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {provider.name}
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {provider.command}
                          </div>
                        </div>
                        <Button
                          variant={alreadyInSequence ? 'ghost' : 'primary'}
                          size="sm"
                          leftIcon={<Icon name={alreadyInSequence ? 'Check' : 'Plus'} size="sm" />}
                          disabled={alreadyInSequence}
                          title={alreadyInSequence ? uiText('console.already.added.to.the.sequence.0f9d6a') : uiText('console.add.to.sequence.78bac1')}
                          onClick={() => addAcpToSequence(provider)}
                        >
                          {alreadyInSequence ? uiText('components.added.abe29a') : uiText('console.add.fadcf2')}
                        </Button>
                      </div>
                    );
                  })}
                  {acpProviders.length === 0 && (
                    <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', padding: '8px 0', textAlign: 'center' }}>
                      {uiText('console.no.acp.provider.configured.create.one.on.the.acp.41e373')}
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
                  {uiText('components.manage.acps.d67b86')}
                </Button>
              </div>
            )}
          </div>
        </CollapsibleCard>
      ) : null}

      <CollapsibleCard
        defaultExpanded
        title={uiText('components.context.007861')}
        subtitle={uiText('console.strategy.used.when.the.conversation.approaches.its.context.limit.cab371')}
      >
        {!compressionEnabled ? (
          <InlineStatus tone="warning">{uiText('console.compaction.unavailable.disabled.in.harness.this.agent.uses.a.fef75f')}</InlineStatus>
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

      <CollapsibleCard
        defaultExpanded
        title={uiText('console.context.injection.a1b2c3')}
        subtitle={uiText('console.control.what.this.agent.injects.into.its.context.d4e5f6')}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <Toggle
            on={injectSkillMarkdown}
            label={uiText('console.inject.skill.markdown.111aaa')}
            helpText={uiText('console.inject.skill.markdown.help.222bbb')}
            onChange={(next) => {
              setInjectSkillMarkdown(next);
              updateField('injectSkillMarkdown', next as never);
            }}
          />
        </div>
      </CollapsibleCard>

      {!cognitivePolicy ? (
        <CollapsibleCard defaultExpanded={false} title={uiText('agents.decisionModel.title')} subtitle={uiText('agents.decisionModel.subtitle')}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Row label={uiText('agents.executionStrategy.label')}>
              <select
                aria-label={uiText('agents.executionStrategy.label')}
                value={executionStrategy ?? resolveExecutionStrategy({ decisionModelId, decisionMode })}
                onChange={(event) => {
                  const next = event.target.value as ExecutionStrategy;
                  setExecutionStrategy(next);
                  updateField('executionStrategy', next);
                }}
                style={inputStyle}
              >
                <option value={ExecutionStrategy.SYSTEM_2_ONLY}>{uiText('agents.executionStrategy.system2Only')}</option>
                <option value={ExecutionStrategy.SYSTEM_1_FIRST}>{uiText('agents.executionStrategy.system1First')}</option>
                <option value={ExecutionStrategy.SYSTEM_2_FIRST}>{uiText('agents.executionStrategy.system2First')}</option>
                <option value={ExecutionStrategy.SYSTEM_1_ONLY}>{uiText('agents.executionStrategy.system1Only')}</option>
              </select>
            </Row>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4 }}>{uiText('agents.executionStrategy.help')}</div>
            {executionStrategy === ExecutionStrategy.SYSTEM_1_FIRST ? (
              <InlineStatus compact>
                {uiText('agents.executionStrategy.system1Requirements')} {uiText('agents.executionStrategy.remoteFallback')}
              </InlineStatus>
            ) : null}
            {executionStrategy === ExecutionStrategy.SYSTEM_1_ONLY ? (
              <InlineStatus compact>{uiText('agents.executionStrategy.system1OnlyRequirements')}</InlineStatus>
            ) : null}
            <Row label={uiText('agents.decisionModel.select.label')}>
              <select
                aria-label={uiText('agents.decisionModel.select.aria')}
                value={decisionModelId ?? 'none'}
                onChange={(e) => {
                  const value = e.target.value;
                  const nextId = value === 'none' ? null : value;
                  setDecisionModelId(nextId);
                  updateField('decisionModelId', nextId as never);
                  if (nextId === null) {
                    setDecisionMode(DecisionMode.NONE);
                    updateField('decisionMode', DecisionMode.NONE);
                  } else if (decisionMode === DecisionMode.NONE) {
                    setDecisionMode(DecisionMode.SHADOW);
                    updateField('decisionMode', DecisionMode.SHADOW);
                  }
                }}
                style={inputStyle}
              >
                <option value="none">{uiText('agents.decisionModel.none')}</option>
                {decisionModels.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                  </option>
                ))}
              </select>
            </Row>

            {decisionModelId ? (
              <>
                <Row label={uiText('agents.decisionModel.mode.label')}>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {[DecisionMode.SHADOW, DecisionMode.AUTHORITY].map((mode) => {
                      const selected = decisionMode === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            setDecisionMode(mode);
                            updateField('decisionMode', mode);
                          }}
                          style={{
                            flex: 1,
                            textAlign: 'center',
                            border: `1px solid ${selected ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                            background: selected ? 'color-mix(in srgb, var(--lk-accent) 12%, var(--lk-bg-2))' : 'var(--lk-bg-2)',
                            color: 'var(--lk-fg)',
                            borderRadius: 8,
                            padding: '8px 12px',
                            fontSize: 12.5,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {mode === DecisionMode.SHADOW ? uiText('agents.decisionModel.mode.shadow') : uiText('agents.decisionModel.mode.authority')}
                        </button>
                      );
                    })}
                  </div>
                </Row>
                <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4 }}>
                  {decisionMode === DecisionMode.SHADOW ? uiText('agents.decisionModel.mode.shadow.help') : uiText('agents.decisionModel.mode.authority.help')}
                </div>

                <details>
                  <summary style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--lk-fg-2)', cursor: 'pointer' }}>
                    {uiText('agents.decisionModel.policy.advanced')}
                  </summary>
                  <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <textarea
                      aria-label={uiText('agents.decisionModel.policy.aria')}
                      rows={6}
                      className="lk-mono"
                      style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5, height: 'auto', padding: '10px 12px' }}
                      value={decisionPolicyText}
                      onChange={(e) => {
                        const text = e.target.value;
                        setDecisionPolicyText(text);
                        if (text.trim() === '') {
                          setDecisionPolicyError(null);
                          updateField('decisionPolicy', null as never);
                          return;
                        }
                        try {
                          const parsed = JSON.parse(text);
                          setDecisionPolicyError(null);
                          updateField('decisionPolicy', parsed as never);
                        } catch {
                          setDecisionPolicyError(uiText('agents.decisionModel.policy.invalidJson'));
                        }
                      }}
                    />
                    {decisionPolicyError ? <InlineStatus tone="error">{decisionPolicyError}</InlineStatus> : null}
                  </div>
                </details>
              </>
            ) : null}

            {decisionModelsQuery.isLoading ? <InlineStatus compact>{uiText('agents.decisionModel.loading')}</InlineStatus> : null}
          </div>
        </CollapsibleCard>
      ) : null}

      <CollapsibleCard defaultExpanded title="Knowledge Labs" subtitle={uiText('console.knowledge.labs.tool.access.help.a1c040')}>
        <KnowledgeLabBindings
          projectId={agent.scopeProjectId}
          labs={knowledgeLabsQuery.data ?? []}
          selectedIds={knowledgeLabIds}
          loading={knowledgeLabsQuery.isLoading}
          failed={knowledgeLabsQuery.isError}
          retry={() => void knowledgeLabsQuery.refetch()}
          onChange={(next) => {
            setKnowledgeLabIds(next);
            updateField('knowledgeLabIds', next as never);
          }}
        />
      </CollapsibleCard>

      {actions && (
        <CollapsibleCard defaultExpanded title={uiText('console.actions.66c341')} subtitle={uiText('console.administrative.operations.for.this.agent.131f69')}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Icon name="Check" size="sm" />}
              disabled={actions.isSaving}
              title={actions.saveError ?? uiText('console.saves.this.tab.s.pending.changes.17bc1c')}
              onClick={actions.onSave}
            >
              {actions.saveLabel}
            </Button>
            <Button
              size="sm"
              leftIcon={<Icon name="Trash" size="sm" />}
              disabled={actions.isDeleting}
              title={uiText('agents.delete.agent.f0f37d')}
              onClick={actions.onDelete}
            >
              {actions.isDeleting ? uiText('console.deleting.agent.a735d2') : uiText('agents.delete.agent.f0f37d')}
            </Button>
          </div>
        </CollapsibleCard>
      )}

      <CollapsibleCard defaultExpanded={false} title={uiText('console.parameters.405e9a')} subtitle={uiText('console.generation.controls.d7dd53')}>
        <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4, marginBottom: 8 }}>
          {uiText('console.applies.only.when.the.active.backend.is.an.llm.f97fbf')}
        </div>
        <Slider
          label={uiText('components.temperature.df1278')}
          value={temperature}
          max={1}
          step={0.05}
          help={uiText('components.higher.more.creative.fc68cd')}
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
          label={uiText('console.repetition.penalty.fc2ba2')}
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
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import './decision-graph.css';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

type AgentRuntimeSectionProps = {
  agent: AgentResponse;
  projectId: string;
};
type RuntimeModel = {
  id: string;
  name: string;
  interactionKind?: 'generative' | 'choice' | null;
  outputModalities?: string[] | null;
  provider?: { name?: string | null } | null;
};
type AcpBackend = { id: string; name: string; command: string };
type DecisionEngine = { id: string; name: string; description: string; isDefault: boolean };

/** Ordered list of model ids: the first entry is the primary, the rest are fallbacks in order. */
function currentModelSequence(agent: AgentResponse): string[] {
  const fromSequence = (agent.executionSequence ?? []).filter((entry) => entry.type === 'model').map((entry) => String(entry.id));
  if (fromSequence.length) return fromSequence;
  const primary = agent.model?.id ? [String(agent.model.id)] : [];
  const fallbacks = (agent.fallbackModelIds ?? []).map((id) => String(id));
  return [...primary, ...fallbacks];
}
function currentAcpId(agent: AgentResponse): string {
  return String(agent.executionSequence?.find((entry) => entry.type === 'acp')?.id ?? agent.acpProvider?.id ?? '');
}

export function AgentRuntimeSection({ agent, projectId }: AgentRuntimeSectionProps) {
  const runtime = trpc.agentRouter.queryAgentEffectiveRuntime.useQuery({ agentId: agent.id, projectId }, { enabled: Boolean(agent.id && projectId) });
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const acpQuery = trpc.acpRouter?.queryAcpProviders?.useQuery?.();
  const acpProviders = (acpQuery?.data ?? []) as AcpBackend[];
  const models = (modelsQuery.data ?? []) as RuntimeModel[];
  const utils = trpc.useUtils();
  const [modelSequence, setModelSequence] = useState<string[]>(() => currentModelSequence(agent));
  const [acpId, setAcpId] = useState<string>(currentAcpId(agent));
  const [backendKind, setBackendKind] = useState<'model' | 'acp'>(currentAcpId(agent) ? 'acp' : 'model');
  const [decisionEngineId, setDecisionEngineId] = useState<string>(() => String(agent.decisionEngineId ?? ''));
  const [errors, setErrors] = useState<string[]>([]);
  const save = trpc.agentRouter.updateAgent.useMutation();
  const primaryModel = models.find((model) => model.id === modelSequence[0]);
  const isSystemOne = backendKind === 'model' && primaryModel?.interactionKind === 'choice';
  const enginesQuery = trpc.decisionEngineRouter.list.useQuery({ projectId }, { enabled: Boolean(projectId) && isSystemOne });
  const engines = (enginesQuery.data ?? []) as DecisionEngine[];
  const effectiveEngineId = decisionEngineId || engines.find((engine) => engine.isDefault)?.id || '';
  // biome-ignore lint/correctness/useExhaustiveDependencies: Agent identity changes reset this selection; background refetch must not interrupt it.
  useEffect(() => {
    setModelSequence(currentModelSequence(agent));
    setAcpId(currentAcpId(agent));
    setBackendKind(currentAcpId(agent) ? 'acp' : 'model');
    setDecisionEngineId(String(agent.decisionEngineId ?? ''));
  }, [agent.id]);

  const saveModelSequence = async (nextSequence: string[]) => {
    const previousSequence = modelSequence;
    setModelSequence(nextSequence);
    try {
      await save.mutateAsync({
        id: agent.id,
        modelId: nextSequence[0] ?? null,
        fallbackModelIds: nextSequence.slice(1),
        executionSequence: nextSequence.map((id) => ({ type: 'model', id })),
      } as never);
      setErrors([]);
      setAcpId('');
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      await runtime.refetch();
    } catch (error) {
      setModelSequence(previousSequence);
      setErrors([error instanceof Error ? error.message : uiText('agentRuntime.saveModelFailed')]);
    }
  };

  const saveEngine = async (nextEngineId: string) => {
    if (!nextEngineId) return;
    const previousEngineId = decisionEngineId;
    setDecisionEngineId(nextEngineId);
    try {
      await save.mutateAsync({ id: agent.id, decisionEngineId: nextEngineId } as never);
      setErrors([]);
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      await runtime.refetch();
    } catch (error) {
      setDecisionEngineId(previousEngineId);
      setErrors([error instanceof Error ? error.message : uiText('agentRuntime.saveEngineFailed')]);
    }
  };

  const saveAcp = async (nextAcpId: string) => {
    if (!nextAcpId) return;
    const previousAcpId = acpId;
    setAcpId(nextAcpId);
    try {
      await save.mutateAsync({
        id: agent.id,
        executionSequence: [{ type: 'acp', id: nextAcpId }],
      });
      setModelSequence([]);
      setErrors([]);
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      await runtime.refetch();
    } catch (error) {
      setAcpId(previousAcpId);
      setErrors([error instanceof Error ? error.message : uiText('agentRuntime.saveAcpFailed')]);
    }
  };

  return (
    <div className="lk-agent-runtime">
      <header>
        <h2>{uiText('agentRuntime.header.title')}</h2>
        <p>{uiText('agentRuntime.header.subtitle')}</p>
      </header>
      <RuntimeModelSelector
        models={models}
        acpProviders={acpProviders}
        modelSequence={modelSequence}
        acpId={acpId}
        backendKind={backendKind}
        onBackendKindChange={setBackendKind}
        busy={save.isPending}
        loading={modelsQuery.isLoading}
        onChangeModelSequence={saveModelSequence}
        onSelectAcp={saveAcp}
      />
      {isSystemOne ? (
        <EnginePicker engines={engines} selectedEngineId={effectiveEngineId} busy={save.isPending} loading={enginesQuery.isLoading} onSelect={saveEngine} />
      ) : null}
      {backendKind === 'model' ? <RuntimeModelNotice primaryModel={primaryModel} fallbackCount={Math.max(0, modelSequence.length - 1)} /> : null}
      {errors.length ? <p role="alert">{errors.join('; ')}</p> : null}
    </div>
  );
}

function RuntimeModelNotice({ primaryModel, fallbackCount }: { primaryModel?: RuntimeModel; fallbackCount: number }) {
  if (!primaryModel) return null;
  return (
    <section className="lk-agent-runtime__notice" aria-label={uiText('agentRuntime.notice.label')}>
      <strong>{primaryModel.name}</strong>
      <p>
        {uiText('agentRuntime.notice.executedVia', { provider: primaryModel.provider?.name ?? uiText('agentRuntime.notice.providerUnknown') })}
        {fallbackCount > 0 ? ` ${uiText('agentRuntime.notice.fallback', { count: fallbackCount })}` : ` ${uiText('agentRuntime.notice.noFallback')}`}{' '}
        {uiText('agentRuntime.notice.toolsAvailable')}
      </p>
    </section>
  );
}

function RuntimeModelSelector({
  models,
  acpProviders,
  modelSequence,
  acpId,
  backendKind,
  onBackendKindChange,
  busy,
  loading,
  onChangeModelSequence,
  onSelectAcp,
}: {
  models: RuntimeModel[];
  acpProviders: AcpBackend[];
  modelSequence: string[];
  acpId: string;
  backendKind: 'model' | 'acp';
  onBackendKindChange: (kind: 'model' | 'acp') => void;
  busy: boolean;
  loading: boolean;
  onChangeModelSequence: (sequence: string[]) => void;
  onSelectAcp: (id: string) => Promise<void>;
}) {
  return (
    <section className="lk-runtime-model" aria-label={uiText('agentRuntime.selector.label')}>
      <h2>{uiText('agentRuntime.selector.title')}</h2>
      <label htmlFor="agent-runtime-backend">{uiText('agentRuntime.selector.executionType')}</label>
      <select
        id="agent-runtime-backend"
        aria-label={uiText('agentRuntime.selector.executionType')}
        value={backendKind}
        disabled={busy}
        onChange={(event) => onBackendKindChange(event.target.value as 'model' | 'acp')}
      >
        <option value="model">{uiText('agentRuntime.selector.optionModel')}</option>
        <option value="acp" disabled={!acpProviders.length}>
          {acpProviders.length ? uiText('agentRuntime.selector.optionAcp') : uiText('agentRuntime.selector.optionAcpNoProvider')}
        </option>
      </select>
      {backendKind === 'acp' ? (
        <>
          <label htmlFor="agent-runtime-acp">{uiText('agentRuntime.selector.acpLabel')}</label>
          <select
            id="agent-runtime-acp"
            aria-label={uiText('agentRuntime.selector.acpLabel')}
            value={acpId}
            disabled={busy}
            onChange={(event) => void onSelectAcp(event.target.value)}
          >
            <option value="" disabled>
              {uiText('agentRuntime.selector.acpPlaceholder')}
            </option>
            {acpProviders.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.name}
              </option>
            ))}
          </select>
          <p>{uiText('agentRuntime.selector.acpNote')}</p>
        </>
      ) : (
        <ModelSequencePicker models={models} sequence={modelSequence} busy={busy} loading={loading} onChange={onChangeModelSequence} />
      )}
    </section>
  );
}

function ModelSequencePicker({
  models,
  sequence,
  busy,
  loading,
  onChange,
}: {
  models: RuntimeModel[];
  sequence: string[];
  busy: boolean;
  loading: boolean;
  onChange: (sequence: string[]) => void;
}) {
  const [search, setSearch] = useState('');
  const modelById = useMemo(() => new Map(models.map((model) => [model.id, model])), [models]);
  const selectedSet = useMemo(() => new Set(sequence), [sequence]);

  const query = search.trim().toLowerCase();
  const availableModels = useMemo(
    () =>
      models
        .filter((model) => !selectedSet.has(model.id))
        .filter((model) => !query || `${model.name} ${model.provider?.name ?? ''}`.toLowerCase().includes(query)),
    [models, selectedSet, query],
  );

  const add = (id: string) => {
    if (busy || selectedSet.has(id)) return;
    onChange([...sequence, id]);
  };
  const remove = (id: string) => {
    if (busy) return;
    onChange(sequence.filter((entry) => entry !== id));
  };
  const move = (index: number, direction: -1 | 1) => {
    if (busy) return;
    const target = index + direction;
    if (target < 0 || target >= sequence.length) return;
    const next = [...sequence];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };
  const makePrimary = (index: number) => {
    if (busy || index === 0) return;
    const next = [...sequence];
    const [picked] = next.splice(index, 1);
    onChange([picked, ...next]);
  };

  const formatModel = (id: string) => {
    const model = modelById.get(id);
    if (!model) return id;
    return `${model.name}${model.provider?.name ? ` (${model.provider.name})` : ''}`;
  };

  return (
    <div className="lk-model-picker">
      <span className="lk-model-picker__label">{uiText('agentRuntime.models.label')}</span>
      <p className="lk-model-picker__hint">{uiText('agentRuntime.models.hint')}</p>

      {sequence.length ? (
        <ol className="lk-model-picker__selected">
          {sequence.map((id, index) => (
            <li key={id} className="lk-model-picker__selected-item" data-primary={index === 0}>
              <span className="lk-model-picker__badge">
                {index === 0 ? uiText('agentRuntime.models.badgePrimary') : uiText('agentRuntime.models.badgeFallback', { index })}
              </span>
              <span className="lk-model-picker__selected-name" title={formatModel(id)}>
                {formatModel(id)}
              </span>
              <span className="lk-model-picker__actions">
                {index > 0 ? (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={uiText('agentRuntime.models.makePrimaryAria', { model: formatModel(id) })}
                    title={uiText('agentRuntime.models.makePrimary')}
                    onClick={() => makePrimary(index)}
                  >
                    ★
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={busy || index === 0}
                  aria-label={uiText('agentRuntime.models.moveUpAria', { model: formatModel(id) })}
                  title={uiText('agentRuntime.models.moveUp')}
                  onClick={() => move(index, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={busy || index === sequence.length - 1}
                  aria-label={uiText('agentRuntime.models.moveDownAria', { model: formatModel(id) })}
                  title={uiText('agentRuntime.models.moveDown')}
                  onClick={() => move(index, 1)}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="lk-model-picker__remove"
                  disabled={busy}
                  aria-label={uiText('agentRuntime.models.removeAria', { model: formatModel(id) })}
                  title={uiText('agentRuntime.models.remove')}
                  onClick={() => remove(id)}
                >
                  ✕
                </button>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="lk-model-picker__empty">{uiText('agentRuntime.models.empty')}</p>
      )}

      <div className="lk-model-picker__list-wrap">
        <input
          className="lk-model-picker__search"
          type="search"
          aria-label={uiText('agentRuntime.models.filterAria')}
          value={search}
          placeholder={loading ? uiText('agentRuntime.models.loading') : uiText('agentRuntime.models.searchPlaceholder', { count: models.length })}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
        <ul className="lk-model-picker__list" aria-label={uiText('agentRuntime.models.availableAria')}>
          {loading ? (
            <li className="lk-model-picker__list-empty">{uiText('agentRuntime.models.loading')}</li>
          ) : availableModels.length ? (
            availableModels.map((model) => (
              <li key={model.id}>
                <button type="button" className="lk-model-picker__option" disabled={busy} onClick={() => add(model.id)}>
                  <span className="lk-model-picker__option-name">{model.name}</span>
                  {model.provider?.name ? <span className="lk-model-picker__option-provider">{model.provider.name}</span> : null}
                  <span className="lk-model-picker__option-add" aria-hidden="true">
                    {sequence.length ? uiText('agentRuntime.models.addFallback') : uiText('agentRuntime.models.addPrimary')}
                  </span>
                </button>
              </li>
            ))
          ) : (
            <li className="lk-model-picker__list-empty">{query ? uiText('agentRuntime.models.noMatch') : uiText('agentRuntime.models.allSelected')}</li>
          )}
        </ul>
      </div>
    </div>
  );
}

function EnginePicker({
  engines,
  selectedEngineId,
  busy,
  loading,
  onSelect,
}: {
  engines: DecisionEngine[];
  selectedEngineId: string;
  busy: boolean;
  loading: boolean;
  onSelect: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const selectedEngine = engines.find((engine) => engine.id === selectedEngineId);
  const query = search.trim().toLowerCase();
  const visibleEngines = useMemo(
    () => engines.filter((engine) => !query || `${engine.name} ${engine.description}`.toLowerCase().includes(query)),
    [engines, query],
  );

  return (
    <section className="lk-model-picker" aria-label={uiText('agentRuntime.engine.label')}>
      <span className="lk-model-picker__label">{uiText('agentRuntime.engine.title')}</span>
      <p className="lk-model-picker__hint">
        {uiText('agentRuntime.engine.hintBefore')} <strong>{uiText('agentRuntime.engine.hintFlow')}</strong> {uiText('agentRuntime.engine.hintAfter')}
      </p>

      {selectedEngine ? (
        <div className="lk-model-picker__selected">
          <div className="lk-model-picker__selected-item" data-primary="true">
            <span className="lk-model-picker__badge">{uiText('agentRuntime.engine.badge')}</span>
            <span className="lk-model-picker__selected-name" title={selectedEngine.name}>
              {selectedEngine.name}
              {selectedEngine.isDefault ? uiText('agentRuntime.engine.default') : ''}
            </span>
          </div>
        </div>
      ) : (
        <p className="lk-model-picker__empty">{loading ? uiText('agentRuntime.engine.loading') : uiText('agentRuntime.engine.emptySelected')}</p>
      )}

      <div className="lk-model-picker__list-wrap">
        <input
          className="lk-model-picker__search"
          type="search"
          aria-label={uiText('agentRuntime.engine.filterAria')}
          value={search}
          placeholder={loading ? uiText('agentRuntime.engine.loading') : uiText('agentRuntime.engine.searchPlaceholder', { count: engines.length })}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
        <ul className="lk-model-picker__list" aria-label={uiText('agentRuntime.engine.availableAria')}>
          {loading ? (
            <li className="lk-model-picker__list-empty">{uiText('agentRuntime.engine.loading')}</li>
          ) : visibleEngines.length ? (
            visibleEngines.map((engine) => {
              const active = engine.id === selectedEngineId;
              return (
                <li key={engine.id}>
                  <button
                    type="button"
                    className="lk-model-picker__option"
                    aria-pressed={active}
                    data-active={active}
                    disabled={busy}
                    onClick={() => onSelect(engine.id)}
                  >
                    <span className="lk-model-picker__option-name">
                      {engine.name}
                      {engine.isDefault ? uiText('agentRuntime.engine.default') : ''}
                    </span>
                    {engine.description ? <span className="lk-model-picker__option-provider">{engine.description}</span> : null}
                    <span className="lk-model-picker__option-add" aria-hidden="true">
                      {active ? uiText('agentRuntime.engine.selected') : uiText('agentRuntime.engine.use')}
                    </span>
                  </button>
                </li>
              );
            })
          ) : (
            <li className="lk-model-picker__list-empty">{query ? uiText('agentRuntime.engine.noMatch') : uiText('agentRuntime.engine.noneAvailable')}</li>
          )}
        </ul>
      </div>
    </section>
  );
}

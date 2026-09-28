import { useEffect, useMemo, useState } from 'react';
import './decision-graph.css';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import { DecisionGraphEditor } from './DecisionGraphEditor';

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

/**
 * Execution type is a UI-only dimension of the persisted backend. It never changes the server
 * schema (modelId/fallbackModelIds/executionSequence/acp): System 1 vs System 2 is derived from
 * the primary model's interactionKind, and ACP from the presence of an acp entry.
 */
type ExecType = 'system1' | 'system2' | 'acp';

/** System 1 models decide via a typed choice; everything else (generative or unknown) is System 2. */
function isChoiceModel(model?: RuntimeModel): boolean {
  return model?.interactionKind === 'choice';
}

/** Derive the execution type from the current sequence/acp so the selector reflects saved state. */
function deriveExecType(acpId: string, primaryModel?: RuntimeModel): ExecType {
  if (acpId) return 'acp';
  return isChoiceModel(primaryModel) ? 'system1' : 'system2';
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
  const [errors, setErrors] = useState<string[]>([]);
  const save = trpc.agentRouter.updateAgent.useMutation();
  const primaryModel = models.find((model) => model.id === modelSequence[0]);
  // Execution type is UI state derived from the persisted backend. When a model sequence is
  // present its System 1/System 2 nature comes from the primary model's interactionKind; when an
  // ACP is selected it is 'acp'. It is kept in state so switching System 1 ⇄ System 2 (which does
  // not change the persisted schema) can re-filter the model list and reset incompatible picks.
  const [execType, setExecType] = useState<ExecType>(() =>
    deriveExecType(
      currentAcpId(agent),
      models.find((model) => model.id === currentModelSequence(agent)[0]),
    ),
  );
  const backendKind: 'model' | 'acp' = execType === 'acp' ? 'acp' : 'model';
  // Decision Card v2 (Phase G) — a System 1 model decides via a single embedded Decision.
  // The Decision is edited directly on the Agent (agent.decisionGraph), defaulting to the
  // single-Decision preset when the agent has none yet.
  const isSystemOne = execType === 'system1';
  const [decisionGraph, setDecisionGraph] = useState<DecisionGraphV1>(() => agent.decisionGraph ?? createSystemOneGraphPreset());
  // Authorized tool names for the Decision editor's tool pickers, taken from the effective
  // runtime capability scope (dynamic catalog) when available.
  const availableTools = useMemo(() => {
    const scopes = (runtime.data?.operations ?? []).flatMap((operation) => operation.capabilityScope?.allowed ?? []);
    return [...new Set(scopes)];
  }, [runtime.data]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Agent identity changes reset this selection; background refetch must not interrupt it.
  useEffect(() => {
    const nextSequence = currentModelSequence(agent);
    const nextAcpId = currentAcpId(agent);
    setModelSequence(nextSequence);
    setAcpId(nextAcpId);
    setExecType(
      deriveExecType(
        nextAcpId,
        models.find((model) => model.id === nextSequence[0]),
      ),
    );
    setDecisionGraph(agent.decisionGraph ?? createSystemOneGraphPreset());
  }, [agent.id]);

  // Models can load after the first render; once the primary model's interactionKind is known,
  // reconcile the derived execution type for a model backend (ACP stays authoritative).
  // biome-ignore lint/correctness/useExhaustiveDependencies: Only re-derive when the primary model resolves; user toggles between system1/system2 are preserved by the model filter, which keeps the sequence compatible.
  useEffect(() => {
    if (execType === 'acp' || !primaryModel) return;
    setExecType(isChoiceModel(primaryModel) ? 'system1' : 'system2');
  }, [primaryModel?.id, primaryModel?.interactionKind]);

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

  // Switching execution type is UI-only: it re-filters the offered models and, when moving between
  // System 1 (choice) and System 2 (generative) with an incompatible current sequence, resets the
  // sequence so the primary and every fallback share the selected model type. ACP is unchanged.
  const changeExecType = (next: ExecType) => {
    if (next === execType) return;
    setExecType(next);
    if (next === 'acp') return;
    const wantChoice = next === 'system1';
    // If any selected model no longer matches the target type, drop the whole sequence and persist
    // the empty backend so the user re-picks compatible models. Compatible sequences are kept.
    const stillCompatible = modelSequence.every((id) => isChoiceModel(models.find((model) => model.id === id)) === wantChoice);
    if (modelSequence.length && !stillCompatible) void saveModelSequence([]);
  };

  // The picker only lists/accepts models matching the selected System type (choice ⇒ System 1,
  // generative/unknown ⇒ System 2). This is what prevents adding a fallback of a different type.
  const modelFilter = (model: RuntimeModel): boolean => (execType === 'system1' ? isChoiceModel(model) : !isChoiceModel(model));

  // Persist the embedded Decision to the Agent. Optimistic: apply locally, roll back on error,
  // then invalidate the project agents list and refetch the effective runtime like the other
  // sections do so the read-only inspection reflects the saved graph.
  const saveDecisionGraph = async (nextGraph: DecisionGraphV1) => {
    const previousGraph = decisionGraph;
    setDecisionGraph(nextGraph);
    try {
      await save.mutateAsync({ id: agent.id, decisionGraph: nextGraph });
      setErrors([]);
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      await runtime.refetch();
    } catch (error) {
      setDecisionGraph(previousGraph);
      setErrors([error instanceof Error ? error.message : uiText('agentRuntime.decision.saveFailed')]);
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
        execType={execType}
        onExecTypeChange={changeExecType}
        modelFilter={modelFilter}
        busy={save.isPending}
        loading={modelsQuery.isLoading}
        onChangeModelSequence={saveModelSequence}
        onSelectAcp={saveAcp}
      />
      {/* Decision Card v2 (Phase G): a System 1 model decides via a single embedded Decision.
          This section edits agent.decisionGraph directly and persists via updateAgent. */}
      {isSystemOne ? (
        <section className="lk-agent-runtime__decision" aria-label={uiText('agentRuntime.decision.title')}>
          <h2>{uiText('agentRuntime.decision.title')}</h2>
          <p>{uiText('agentRuntime.decision.subtitle')}</p>
          <DecisionGraphEditor graph={decisionGraph} onChange={(graph) => void saveDecisionGraph(graph)} availableTools={availableTools} />
        </section>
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
  execType,
  onExecTypeChange,
  modelFilter,
  busy,
  loading,
  onChangeModelSequence,
  onSelectAcp,
}: {
  models: RuntimeModel[];
  acpProviders: AcpBackend[];
  modelSequence: string[];
  acpId: string;
  execType: ExecType;
  onExecTypeChange: (execType: ExecType) => void;
  modelFilter: (model: RuntimeModel) => boolean;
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
        value={execType}
        disabled={busy}
        onChange={(event) => onExecTypeChange(event.target.value as ExecType)}
      >
        <option value="system1">{uiText('agentRuntime.selector.optionSystem1')}</option>
        <option value="system2">{uiText('agentRuntime.selector.optionSystem2')}</option>
        <option value="acp" disabled={!acpProviders.length}>
          {acpProviders.length ? uiText('agentRuntime.selector.optionAcp') : uiText('agentRuntime.selector.optionAcpNoProvider')}
        </option>
      </select>
      {execType === 'acp' ? (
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
        <ModelSequencePicker
          models={models}
          modelFilter={modelFilter}
          sequence={modelSequence}
          busy={busy}
          loading={loading}
          onChange={onChangeModelSequence}
        />
      )}
    </section>
  );
}

function ModelSequencePicker({
  models,
  modelFilter,
  sequence,
  busy,
  loading,
  onChange,
}: {
  models: RuntimeModel[];
  modelFilter: (model: RuntimeModel) => boolean;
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
        // Only offer models compatible with the selected System type, so the primary and every
        // fallback share the same interactionKind (a fallback cannot differ from the primary).
        .filter((model) => modelFilter(model))
        .filter((model) => !selectedSet.has(model.id))
        .filter((model) => !query || `${model.name} ${model.provider?.name ?? ''}`.toLowerCase().includes(query)),
    [models, modelFilter, selectedSet, query],
  );

  const add = (id: string) => {
    if (busy || selectedSet.has(id)) return;
    // Guard against adding a model of the wrong type even if the id is passed directly.
    const model = modelById.get(id);
    if (model && !modelFilter(model)) return;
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

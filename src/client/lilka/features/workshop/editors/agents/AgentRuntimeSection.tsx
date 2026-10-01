import { useEffect, useMemo, useState } from 'react';
import { ActionSurfaceSettings } from './ActionSurfaceSettings';
import './decision-graph.css';
import { Icon } from '@/client/lilka/components/atoms/Icon';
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
 * Cognitive execution kind is UI-only. System 1 vs System 2 is derived from the primary model's
 * interactionKind when the backend is a model sequence; ACP is always System 2 (generative path).
 */
type CognitiveKind = 'system1' | 'system2';
type System2Backend = 'model' | 'acp';

/** System 1 models decide via a typed choice; everything else (generative or unknown) is System 2. */
function isChoiceModel(model?: RuntimeModel): boolean {
  return model?.interactionKind === 'choice';
}

function deriveCognitiveKind(acpId: string, primaryModel?: RuntimeModel): CognitiveKind {
  if (acpId) return 'system2';
  return isChoiceModel(primaryModel) ? 'system1' : 'system2';
}

function deriveSystem2Backend(acpId: string): System2Backend {
  return acpId ? 'acp' : 'model';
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
  const [generationModelId, setGenerationModelId] = useState<string>(agent.generationModelId ?? '');
  const [errors, setErrors] = useState<string[]>([]);
  const save = trpc.agentRouter.updateAgent.useMutation();
  const primaryModel = models.find((model) => model.id === modelSequence[0]);
  const initialAcpId = currentAcpId(agent);
  const initialPrimary = models.find((model) => model.id === currentModelSequence(agent)[0]);
  const [cognitiveKind, setCognitiveKind] = useState<CognitiveKind>(() => deriveCognitiveKind(initialAcpId, initialPrimary));
  const [system2Backend, setSystem2Backend] = useState<System2Backend>(() => deriveSystem2Backend(initialAcpId));
  // Decision Card v2 (Phase G) — a System 1 model decides via a single embedded Decision.
  // The Decision is edited directly on the Agent (agent.decisionGraph), defaulting to the
  // single-Decision preset when the agent has none yet.
  const isSystemOne = cognitiveKind === 'system1';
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
    setCognitiveKind(
      deriveCognitiveKind(
        nextAcpId,
        models.find((model) => model.id === nextSequence[0]),
      ),
    );
    setSystem2Backend(deriveSystem2Backend(nextAcpId));
    setDecisionGraph(agent.decisionGraph ?? createSystemOneGraphPreset());
    setGenerationModelId(agent.generationModelId ?? '');
  }, [agent.id]);

  useEffect(() => {
    setGenerationModelId(agent.generationModelId ?? '');
  }, [agent.generationModelId]);

  // Models can load after the first render; reconcile cognitive kind for a model backend only.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Only re-derive when the primary model resolves; user toggles between system1/system2 are preserved by the model filter, which keeps the sequence compatible.
  useEffect(() => {
    if (system2Backend === 'acp' || !primaryModel) return;
    setCognitiveKind(isChoiceModel(primaryModel) ? 'system1' : 'system2');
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

  const changeCognitiveKind = (next: CognitiveKind) => {
    if (next === cognitiveKind) return;
    setCognitiveKind(next);
    if (next === 'system2') {
      setSystem2Backend(acpId ? 'acp' : 'model');
      if (acpId) return;
    } else if (acpId) {
      setSystem2Backend('model');
      void saveModelSequence([]);
      return;
    }
    const wantChoice = next === 'system1';
    const stillCompatible = modelSequence.every((id) => isChoiceModel(models.find((model) => model.id === id)) === wantChoice);
    if (modelSequence.length && !stillCompatible) void saveModelSequence([]);
  };

  const changeSystem2Backend = (next: System2Backend) => {
    if (next === system2Backend) return;
    setSystem2Backend(next);
    if (next === 'acp') {
      if (modelSequence.length) void saveModelSequence([]);
      return;
    }
    if (acpId) void saveModelSequence([]);
  };

  const modelFilter = (model: RuntimeModel): boolean => (cognitiveKind === 'system1' ? isChoiceModel(model) : !isChoiceModel(model));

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
      <RuntimeModelSelector
        models={models}
        acpProviders={acpProviders}
        modelSequence={modelSequence}
        acpId={acpId}
        cognitiveKind={cognitiveKind}
        system2Backend={system2Backend}
        onCognitiveKindChange={changeCognitiveKind}
        onSystem2BackendChange={changeSystem2Backend}
        modelFilter={modelFilter}
        busy={save.isPending}
        loading={modelsQuery.isLoading}
        onChangeModelSequence={saveModelSequence}
        onSelectAcp={saveAcp}
      />
      {isSystemOne ? (
        <section className="lk-agent-runtime__notice" aria-label="Generation delegation">
          <h3>Optional System 2 generator</h3>
          <p>
            System 1 always decides with choice. Configure a System 2 model to generate declared fields after an action is selected. Without a generator, only
            fully materialized actions are available. Delegation adds a model request and its token/cost usage only when the selected action requires generated
            fields.
          </p>
          <label htmlFor="action-generation-model">Default generation model</label>
          <select
            id="action-generation-model"
            aria-label="Default generation model"
            disabled={save.isPending}
            value={generationModelId}
            onChange={async (event) => {
              const selected = event.target.value;
              const previous = generationModelId;
              setGenerationModelId(selected);
              try {
                await save.mutateAsync({ id: agent.id, generationModelId: selected || null });
                await utils.agentRouter.invalidate();
                await runtime.refetch();
                setErrors([]);
              } catch (error) {
                setGenerationModelId(previous);
                setErrors([error instanceof Error ? error.message : String(error)]);
              }
            }}
          >
            <option value="">None — choice-only actions</option>
            {models
              .filter((model) => model.interactionKind === 'generative')
              .map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
          </select>
          <p>
            {generationModelId
              ? 'Availability: choice actions and actions with delegated generate fields.'
              : 'Availability: choice actions only; generate fields are unavailable.'}
          </p>
        </section>
      ) : null}
      <ActionSurfaceSettings
        value={agent.actionSurface}
        systemOne={isSystemOne}
        delegatedGeneration={isSystemOne && Boolean(generationModelId)}
        busy={save.isPending}
        externalAcp={system2Backend === 'acp'}
        onSave={async (actionSurface) => {
          await save.mutateAsync({ id: agent.id, actionSurface });
          await utils.agentRouter.invalidate();
        }}
      />
      {isSystemOne &&
      decisionGraph.nodes.some(
        (node) =>
          node.kind === 'decision' &&
          (node.questions.some((question) => question.kind !== 'choice') ||
            (node.assembly?.toolPlans ?? []).some((plan) => plan.toolRef.kind !== 'fromQuestion' || Object.keys(plan.arguments).length > 0)),
      ) ? (
        <section className="lk-agent-runtime__notice" role="alert">
          <p>
            This saved Decision uses legacy questions or manually assembled tool arguments. Action Surface decisions support choice exclusively. Reset to the
            choice preset to configure this agent.
          </p>
          <button
            type="button"
            disabled={save.isPending}
            onClick={() =>
              void saveDecisionGraph({
                ...createSystemOneGraphPreset(),
                revision: decisionGraph.revision + 1,
                defaultResponses: decisionGraph.defaultResponses,
              })
            }
          >
            Reset to choice preset
          </button>
        </section>
      ) : isSystemOne ? (
        <section className="lk-agent-runtime__decision" aria-label={uiText('agentRuntime.decision.title')}>
          <DecisionGraphEditor
            graph={decisionGraph}
            onChange={(graph) => void saveDecisionGraph(graph)}
            availableTools={availableTools}
            agentRuntime
            onResetToDefault={() =>
              void saveDecisionGraph({
                ...createSystemOneGraphPreset(),
                revision: decisionGraph.revision + 1,
                defaultResponses: decisionGraph.defaultResponses,
              })
            }
          />
        </section>
      ) : null}
      {cognitiveKind === 'system2' && system2Backend === 'model' ? (
        <RuntimeModelNotice primaryModel={primaryModel} fallbackCount={Math.max(0, modelSequence.length - 1)} />
      ) : null}
      {errors.length ? <p role="alert">{errors.join('; ')}</p> : null}
    </div>
  );
}

function InlineInfoTip({ label }: { label: string }) {
  return (
    <button type="button" className="lk-inline-info-tip" aria-label={label}>
      <Icon name="Info" size="sm" />
      <span className="lk-inline-info-tip__panel" role="tooltip">
        {label}
      </span>
    </button>
  );
}

function FieldLabel({ htmlFor, label, hint }: { htmlFor?: string; label: string; hint: string }) {
  return (
    <div className="lk-runtime-field-label">
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
      <InlineInfoTip label={hint} />
    </div>
  );
}

function RuntimeModelNotice({ primaryModel, fallbackCount }: { primaryModel?: RuntimeModel; fallbackCount: number }) {
  if (!primaryModel) return null;
  return (
    <section className="lk-agent-runtime__notice" aria-label={uiText('agentRuntime.notice.label')}>
      <strong>{primaryModel.name}</strong>
      <p>
        {uiText('agentRuntime.notice.executedVia', {
          provider: primaryModel.provider?.name ?? uiText('agentRuntime.notice.providerUnknown'),
        })}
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
  cognitiveKind,
  system2Backend,
  onCognitiveKindChange,
  onSystem2BackendChange,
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
  cognitiveKind: CognitiveKind;
  system2Backend: System2Backend;
  onCognitiveKindChange: (kind: CognitiveKind) => void;
  onSystem2BackendChange: (backend: System2Backend) => void;
  modelFilter: (model: RuntimeModel) => boolean;
  busy: boolean;
  loading: boolean;
  onChangeModelSequence: (sequence: string[]) => void;
  onSelectAcp: (id: string) => Promise<void>;
}) {
  const showModelPicker = cognitiveKind === 'system1' || (cognitiveKind === 'system2' && system2Backend === 'model');
  return (
    <section className="lk-runtime-model" aria-label={uiText('agentRuntime.selector.label')}>
      <FieldLabel
        htmlFor="agent-runtime-backend"
        label={uiText('agentRuntime.selector.executionType')}
        hint={uiText('agentRuntime.selector.executionTypeHint')}
      />
      <select
        id="agent-runtime-backend"
        aria-label={uiText('agentRuntime.selector.executionType')}
        value={cognitiveKind}
        disabled={busy}
        onChange={(event) => onCognitiveKindChange(event.target.value as CognitiveKind)}
      >
        <option value="system1">{uiText('agentRuntime.selector.optionSystem1')}</option>
        <option value="system2">{uiText('agentRuntime.selector.optionSystem2')}</option>
      </select>
      {cognitiveKind === 'system2' ? (
        <>
          <label htmlFor="agent-runtime-system2-backend">{uiText('agentRuntime.selector.system2Backend')}</label>
          <select
            id="agent-runtime-system2-backend"
            aria-label={uiText('agentRuntime.selector.system2Backend')}
            value={system2Backend}
            disabled={busy}
            onChange={(event) => onSystem2BackendChange(event.target.value as System2Backend)}
          >
            <option value="model">{uiText('agentRuntime.selector.optionModel')}</option>
            <option value="acp" disabled={!acpProviders.length}>
              {acpProviders.length ? uiText('agentRuntime.selector.optionAcp') : uiText('agentRuntime.selector.optionAcpNoProvider')}
            </option>
          </select>
        </>
      ) : null}
      {cognitiveKind === 'system2' && system2Backend === 'acp' ? (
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
      ) : null}
      {showModelPicker ? (
        <ModelSequencePickerControl
          models={models}
          modelFilter={modelFilter}
          sequence={modelSequence}
          busy={busy}
          loading={loading}
          onChange={onChangeModelSequence}
        />
      ) : null}
    </section>
  );
}

function ModelSequencePickerControl({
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
  const modelById = useMemo(() => new Map(models.map((model) => [model.id, model])), [models]);
  const formatModel = (id: string) => {
    const model = modelById.get(id);
    if (!model) return id;
    return `${model.name}${model.provider?.name ? ` (${model.provider.name})` : ''}`;
  };
  const fallbackCount = Math.max(0, sequence.length - 1);
  const summary = sequence[0] != null ? formatModel(sequence[0]) : uiText('agentRuntime.models.summaryEmpty');

  return (
    <div className="lk-model-picker-control">
      <div className="lk-model-picker__label-row">
        <span className="lk-model-picker__label">{uiText('agentRuntime.models.label')}</span>
        <InlineInfoTip label={uiText('agentRuntime.models.hint')} />
      </div>
      <details className="lk-model-picker-details">
        <summary className="lk-model-picker__open" aria-label={uiText('agentRuntime.models.expandPickerAria')}>
          <span className="lk-model-picker__open-summary" title={summary}>
            {summary}
          </span>
          {fallbackCount > 0 ? (
            <span className="lk-model-picker__open-fallbacks">
              {uiText('agentRuntime.models.fallbacksToggle', {
                count: fallbackCount,
              })}
            </span>
          ) : null}
        </summary>
        <ModelSequencePicker
          models={models}
          modelFilter={modelFilter}
          sequence={sequence}
          busy={busy}
          loading={loading}
          onChange={onChange}
          collapsibleFallbacks
        />
      </details>
    </div>
  );
}

function ModelSequencePicker({
  models,
  modelFilter,
  sequence,
  busy,
  loading,
  onChange,
  collapsibleFallbacks = false,
  inModal = false,
}: {
  models: RuntimeModel[];
  modelFilter: (model: RuntimeModel) => boolean;
  sequence: string[];
  busy: boolean;
  loading: boolean;
  onChange: (sequence: string[]) => void;
  collapsibleFallbacks?: boolean;
  inModal?: boolean;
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

  const renderSelectedItem = (id: string, index: number) => (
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
            aria-label={uiText('agentRuntime.models.makePrimaryAria', {
              model: formatModel(id),
            })}
            title={uiText('agentRuntime.models.makePrimary')}
            onClick={() => makePrimary(index)}
          >
            ★
          </button>
        ) : null}
        <button
          type="button"
          disabled={busy || index === 0}
          aria-label={uiText('agentRuntime.models.moveUpAria', {
            model: formatModel(id),
          })}
          title={uiText('agentRuntime.models.moveUp')}
          onClick={() => move(index, -1)}
        >
          ↑
        </button>
        <button
          type="button"
          disabled={busy || index === sequence.length - 1}
          aria-label={uiText('agentRuntime.models.moveDownAria', {
            model: formatModel(id),
          })}
          title={uiText('agentRuntime.models.moveDown')}
          onClick={() => move(index, 1)}
        >
          ↓
        </button>
        <button
          type="button"
          className="lk-model-picker__remove"
          disabled={busy}
          aria-label={uiText('agentRuntime.models.removeAria', {
            model: formatModel(id),
          })}
          title={uiText('agentRuntime.models.remove')}
          onClick={() => remove(id)}
        >
          ✕
        </button>
      </span>
    </li>
  );

  return (
    <div className="lk-model-picker" data-in-modal={inModal || undefined}>
      {collapsibleFallbacks ? (
        sequence.length ? (
          <div className="lk-model-picker__selected-stack">
            {sequence[0] ? (
              <ol className="lk-model-picker__selected">{renderSelectedItem(sequence[0], 0)}</ol>
            ) : (
              <p className="lk-model-picker__empty">{uiText('agentRuntime.models.empty')}</p>
            )}
            {sequence.length > 1 ? (
              <details className="lk-model-picker__fallbacks">
                <summary>
                  {uiText('agentRuntime.models.fallbacksToggle', {
                    count: sequence.length - 1,
                  })}
                </summary>
                <ol className="lk-model-picker__selected">{sequence.slice(1).map((id, offset) => renderSelectedItem(id, offset + 1))}</ol>
              </details>
            ) : null}
          </div>
        ) : (
          <p className="lk-model-picker__empty">{uiText('agentRuntime.models.empty')}</p>
        )
      ) : sequence.length ? (
        <ol className="lk-model-picker__selected">{sequence.map((id, index) => renderSelectedItem(id, index))}</ol>
      ) : (
        <p className="lk-model-picker__empty">{uiText('agentRuntime.models.empty')}</p>
      )}

      <div className="lk-model-picker__list-wrap">
        <input
          className="lk-model-picker__search"
          type="search"
          aria-label={uiText('agentRuntime.models.filterAria')}
          value={search}
          placeholder={
            loading
              ? uiText('agentRuntime.models.loading')
              : uiText('agentRuntime.models.searchPlaceholder', {
                  count: models.length,
                })
          }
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

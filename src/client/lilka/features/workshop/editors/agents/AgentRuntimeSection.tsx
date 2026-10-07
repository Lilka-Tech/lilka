import { useEffect, useMemo, useState } from 'react';
import './decision-graph.css';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import {
  type AgentCognitiveKind as CognitiveKind,
  currentAcpFallbackModelSequence,
  currentAcpId,
  currentModelSequence,
  deriveCognitiveKind,
  deriveSystem2Backend,
  isChoiceModel,
  type System2Backend,
} from '@/client/lilka/utils/agent-cognitive-kind';
import { isLilkaFreeConfigured } from '@/client/lilka/utils/lilka-free-setup.client';
import { groupModelsForPicker } from '@/client/lilka/utils/model-picker-groups';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

type AgentRuntimeSectionProps = {
  agent: AgentResponse;
  projectId: string;
  embedded?: boolean;
};
type RuntimeModel = {
  id: string;
  name: string;
  interactionKind?: 'generative' | 'choice' | null;
  outputModalities?: string[] | null;
  provider?: { name?: string | null } | null;
};
type AcpBackend = { id: string; name: string; command: string };

export function AgentRuntimeSection({ agent, projectId, embedded }: AgentRuntimeSectionProps) {
  const runtime = trpc.agentRouter.queryAgentEffectiveRuntime.useQuery({ agentId: agent.id, projectId }, { enabled: Boolean(agent.id && projectId) });
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const freeSetupQuery = trpc.freeSetupRouter.describeFreeSetup.useQuery();
  const lilkaFreeConfigured = isLilkaFreeConfigured(freeSetupQuery.data);
  const acpQuery = trpc.acpRouter?.queryAcpProviders?.useQuery?.();
  const acpProviders = (acpQuery?.data ?? []) as AcpBackend[];
  const models = (modelsQuery.data ?? []) as RuntimeModel[];
  const utils = trpc.useUtils();
  const [modelSequence, setModelSequence] = useState<string[]>(() => currentModelSequence(agent));
  const [acpId, setAcpId] = useState<string>(currentAcpId(agent));
  const [acpFallbackSequence, setAcpFallbackSequence] = useState<string[]>(() => currentAcpFallbackModelSequence(agent));
  const [errors, setErrors] = useState<string[]>([]);
  const save = trpc.agentRouter.updateAgent.useMutation();
  const primaryModel = models.find((model) => model.id === modelSequence[0]);
  const initialAcpId = currentAcpId(agent);
  const initialPrimary = models.find((model) => model.id === currentModelSequence(agent)[0]);
  const [cognitiveKind, setCognitiveKind] = useState<CognitiveKind>(() => deriveCognitiveKind(initialAcpId, initialPrimary));
  const [system2Backend, setSystem2Backend] = useState<System2Backend>(() => deriveSystem2Backend(initialAcpId));
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on agent identity changes only; query refresh must preserve the user's unsaved runtime selection.
  useEffect(() => {
    const nextSequence = currentModelSequence(agent);
    const nextAcpId = currentAcpId(agent);
    setModelSequence(nextSequence);
    setAcpId(nextAcpId);
    setAcpFallbackSequence(currentAcpFallbackModelSequence(agent));
    setCognitiveKind(
      deriveCognitiveKind(
        nextAcpId,
        models.find((model) => model.id === nextSequence[0]),
      ),
    );
    setSystem2Backend(deriveSystem2Backend(nextAcpId));
  }, [agent.id]);

  useEffect(() => {
    if (system2Backend === 'acp' || !primaryModel) return;
    setCognitiveKind(isChoiceModel(primaryModel) ? 'system1' : 'system2');
  }, [primaryModel, system2Backend]);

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

  const buildAcpExecutionSequence = (primaryAcpId: string, fallbackModelIds: string[]) => [
    { type: 'acp' as const, id: primaryAcpId },
    ...fallbackModelIds.map((id) => ({ type: 'model' as const, id })),
  ];

  const saveAcpExecution = async (primaryAcpId: string, fallbackModelIds: string[]) => {
    if (!primaryAcpId) return;
    const previousAcpId = acpId;
    const previousFallbacks = acpFallbackSequence;
    setAcpId(primaryAcpId);
    setAcpFallbackSequence(fallbackModelIds);
    try {
      await save.mutateAsync({
        id: agent.id,
        executionSequence: buildAcpExecutionSequence(primaryAcpId, fallbackModelIds),
      });
      setModelSequence([]);
      setErrors([]);
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      await runtime.refetch();
    } catch (error) {
      setAcpId(previousAcpId);
      setAcpFallbackSequence(previousFallbacks);
      setErrors([error instanceof Error ? error.message : uiText('agentRuntime.saveAcpFailed')]);
    }
  };

  const saveAcp = async (nextAcpId: string) => saveAcpExecution(nextAcpId, acpFallbackSequence);

  const saveAcpFallbackSequence = async (nextFallbacks: string[]) => saveAcpExecution(acpId, nextFallbacks);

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

  return (
    <div className="lk-agent-runtime" data-embedded={embedded || undefined}>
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
        acpFallbackSequence={acpFallbackSequence}
        onChangeAcpFallbackSequence={saveAcpFallbackSequence}
      />
      {cognitiveKind === 'system2' && system2Backend === 'model' ? (
        <RuntimeModelNotice primaryModel={primaryModel} fallbackCount={Math.max(0, modelSequence.length - 1)} />
      ) : null}
      {cognitiveKind === 'system2' && system2Backend === 'acp' && acpFallbackSequence.length > 0 ? (
        <section className="lk-agent-runtime__notice" aria-label={uiText('agentRuntime.notice.acpFallbackLabel')}>
          <p>{uiText('agentRuntime.notice.acpFallbackDefaults')}</p>
        </section>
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
  acpFallbackSequence,
  onChangeAcpFallbackSequence,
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
  acpFallbackSequence: string[];
  onChangeAcpFallbackSequence: (sequence: string[]) => Promise<void>;
}) {
  const showModelPicker = cognitiveKind === 'system1' || (cognitiveKind === 'system2' && system2Backend === 'model');
  const acpGenerativeFilter = (model: RuntimeModel) => !isChoiceModel(model);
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
          {acpFallbackSequence.length === 0 ? <p>{uiText('agentRuntime.selector.acpNote')}</p> : null}
          <ModelSequencePickerControl
            models={models}
            modelFilter={acpGenerativeFilter}
            sequence={acpFallbackSequence}
            busy={busy}
            loading={loading}
            onChange={(sequence) => void onChangeAcpFallbackSequence(sequence)}
            label={uiText('agentRuntime.selector.acpFallbackLabel')}
            hint={uiText('agentRuntime.selector.acpFallbackHint')}
            emptySummary={uiText('agentRuntime.selector.acpFallbackEmpty')}
            lilkaFreeConfigured={lilkaFreeConfigured}
          />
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
          lilkaFreeConfigured={lilkaFreeConfigured}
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
  label = uiText('agentRuntime.models.label'),
  hint = uiText('agentRuntime.models.hint'),
  emptySummary = uiText('agentRuntime.models.summaryEmpty'),
  lilkaFreeConfigured = false,
}: {
  models: RuntimeModel[];
  modelFilter: (model: RuntimeModel) => boolean;
  sequence: string[];
  busy: boolean;
  loading: boolean;
  onChange: (sequence: string[]) => void;
  label?: string;
  hint?: string;
  emptySummary?: string;
  lilkaFreeConfigured?: boolean;
}) {
  const modelById = useMemo(() => new Map(models.map((model) => [model.id, model])), [models]);
  const formatModel = (id: string) => {
    const model = modelById.get(id);
    if (!model) return id;
    return `${model.name}${model.provider?.name ? ` (${model.provider.name})` : ''}`;
  };
  const fallbackCount = Math.max(0, sequence.length - 1);
  const summary = sequence[0] != null ? formatModel(sequence[0]) : emptySummary;

  return (
    <div className="lk-model-picker-control">
      <div className="lk-model-picker__label-row">
        <span className="lk-model-picker__label">{label}</span>
        <InlineInfoTip label={hint} />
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
          lilkaFreeConfigured={lilkaFreeConfigured}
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
  lilkaFreeConfigured = false,
}: {
  models: RuntimeModel[];
  modelFilter: (model: RuntimeModel) => boolean;
  sequence: string[];
  busy: boolean;
  loading: boolean;
  onChange: (sequence: string[]) => void;
  collapsibleFallbacks?: boolean;
  inModal?: boolean;
  lilkaFreeConfigured?: boolean;
}) {
  const [search, setSearch] = useState('');
  const modelById = useMemo(() => new Map(models.map((model) => [model.id, model])), [models]);
  const selectedSet = useMemo(() => new Set(sequence), [sequence]);

  const query = search.trim().toLowerCase();
  const providerGroups = useMemo(
    () =>
      groupModelsForPicker(models, {
        lilkaFreeConfigured,
        filter: modelFilter,
        excludeIds: selectedSet,
        query,
      }),
    [models, modelFilter, selectedSet, query, lilkaFreeConfigured],
  );
  const availableCount = useMemo(() => providerGroups.reduce((total, group) => total + group.models.length, 0), [providerGroups]);

  const add = (id: string) => {
    if (busy || selectedSet.has(id)) return;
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
          ) : availableCount ? (
            providerGroups.map((group) => (
              <li key={group.providerName} className="lk-model-picker__provider-group" role="presentation">
                <div className="lk-model-picker__provider-label">{group.displayName}</div>
                <ul className="lk-model-picker__provider-models" aria-label={group.displayName}>
                  {group.models.map((model) => (
                    <li key={model.id}>
                      <button type="button" className="lk-model-picker__option" disabled={busy} onClick={() => add(model.id)}>
                        <span className="lk-model-picker__option-name">{model.name}</span>
                        <span className="lk-model-picker__option-add" aria-hidden="true">
                          {sequence.length ? uiText('agentRuntime.models.addFallback') : uiText('agentRuntime.models.addPrimary')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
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

import { useEffect, useMemo, useState } from 'react';
import './decision-graph.css';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { modelPipelineTaskChips } from '@/client/lilka/features/console/modelPresentation';
import { ResourceModelsSelectorPanel } from '@/client/lilka/features/workshop/components/ResourceModelsSelectorPanel';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { isChoiceModel } from '@/client/lilka/utils/agent-cognitive-kind';
import { isLilkaFreeConfigured } from '@/client/lilka/utils/lilka-free-setup.client';
import { groupModelsForPicker } from '@/client/lilka/utils/model-picker-groups';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import type { DotAgentsModelsConfig } from '@/shared/dotagents-sdk';
import { normalizeAgentCapabilityModels } from '@/shared/models/capability-defaults.schema';
import { resolveAutoExposedCapabilityTools } from '@/shared/models/model-pipeline-tasks';

type RuntimeModel = {
  id: string;
  name: string;
  interactionKind?: 'generative' | 'choice' | 'embedding' | 'transcription' | 'media' | null;
  inputModalities?: string[] | null;
  outputModalities?: string[] | null;
  pipelineTag?: string | null;
  provider?: { id?: string; name?: string | null } | null;
};
type Provider = {
  id: string;
  name: string;
  credentials?: { id: string; name: string; configured: boolean }[];
};

function initialSelection(agent: AgentResponse): ExecutionBackendEntry | undefined {
  return (
    agent.executionSequence?.[0] ??
    (agent.model?.id ? { type: 'model', id: String(agent.model.id) } : agent.acpProvider?.id ? { type: 'acp', id: String(agent.acpProvider.id) } : undefined)
  );
}

export function AgentRuntimeSection({
  agent,
  projectId,
  embedded,
  onSaved,
}: {
  agent: AgentResponse;
  projectId?: string;
  embedded?: boolean;
  onSaved?: () => void;
}) {
  const runtime = trpc.agentRouter.queryAgentEffectiveRuntime.useQuery(
    { agentId: agent.id, projectId: projectId ?? '' },
    { enabled: Boolean(agent.id && projectId) },
  );
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const providersQuery = trpc.providerRouter.queryProviders.useQuery();
  const freeSetupQuery = trpc.freeSetupRouter.describeFreeSetup.useQuery();
  const acpQuery = trpc.acpRouter.queryAcpProviders.useQuery();
  const acpProviders = (acpQuery.data ?? []) as { id: UUID; name: string }[];
  const models = (modelsQuery.data ?? []) as RuntimeModel[];
  const providers = (providersQuery.data ?? []) as Provider[];
  const utils = trpc.useUtils();
  const save = trpc.agentRouter.updateAgent.useMutation();
  const [selection, setSelection] = useState<ExecutionBackendEntry | undefined>(() => initialSelection(agent));
  const [backend, setBackend] = useState<'model' | 'acp'>(() => initialSelection(agent)?.type ?? 'model');
  const [legacySequence, setLegacySequence] = useState(() => (agent.executionSequence?.length ?? 0) > 1 || Boolean(agent.fallbackModelIds?.length));
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  // biome-ignore lint/correctness/useExhaustiveDependencies: query refresh must preserve the user's runtime selection.
  useEffect(() => {
    const next = initialSelection(agent);
    setSelection(next);
    setBackend(next?.type ?? 'model');
    setLegacySequence((agent.executionSequence?.length ?? 0) > 1 || Boolean(agent.fallbackModelIds?.length));
    setError('');
    setSearch('');
  }, [agent.id]);

  const groups = useMemo(
    () =>
      groupModelsForPicker(models, {
        lilkaFreeConfigured: isLilkaFreeConfigured(freeSetupQuery.data),
        filter: (model) => !isChoiceModel(model as RuntimeModel),
        query: search,
      }),
    [models, freeSetupQuery.data, search],
  );
  const selectedModel = selection?.type === 'model' ? models.find((model) => model.id === selection.id) : undefined;
  const provider = providers.find((item) =>
    selectedModel?.provider?.id ? item.id === selectedModel.provider.id : item.name === selectedModel?.provider?.name,
  );

  const select = async (next: ExecutionBackendEntry) => {
    const previous = selection;
    setSelection(next);
    try {
      await save.mutateAsync({ id: agent.id, executionSequence: [next] });
      setLegacySequence(false);
      setError('');
      if (projectId) {
        await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
        await runtime.refetch();
      }
      await utils.agentRouter.queryAgents.invalidate();
      onSaved?.();
    } catch (cause) {
      setSelection(previous);
      setError(cause instanceof Error ? cause.message : uiText('agentRuntime.saveModelFailed'));
    }
  };

  const saveCapabilityModels = async (nextModels: DotAgentsModelsConfig) => {
    try {
      const normalized = normalizeAgentCapabilityModels(nextModels as Record<string, string | null | undefined>);
      await save.mutateAsync({ id: agent.id, capabilityModels: normalized });
      setError('');
      if (projectId) {
        await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
        await runtime.refetch();
      }
      await utils.agentRouter.queryAgents.invalidate();
      onSaved?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : uiText('agentRuntime.saveModelFailed'));
    }
  };

  const autoExposedPreview = useMemo(() => resolveAutoExposedCapabilityTools(agent.capabilityModels), [agent.capabilityModels]);
  const isManagedDirectAcp = agent.type === 'acp_direct' || Boolean((agent as { managedAcpProviderId?: string | null }).managedAcpProviderId);

  return (
    <div className="lk-agent-runtime" data-embedded={embedded || undefined}>
      <section className="lk-runtime-model" aria-label={uiText('agentRuntime.selector.label')}>
        <label htmlFor="agent-runtime-backend">{uiText('agentRuntime.selector.executionType')}</label>
        <select
          id="agent-runtime-backend"
          aria-label={uiText('agentRuntime.selector.executionType')}
          value={isManagedDirectAcp ? 'acp' : backend}
          disabled={save.isPending || isManagedDirectAcp}
          onChange={(event) => setBackend(event.target.value as 'model' | 'acp')}
        >
          <option value="model">{uiText('agentRuntime.selector.optionModel')}</option>
          <option value="acp" disabled={!acpQuery.data?.length}>
            {uiText('agentRuntime.selector.optionAcp')}
          </option>
        </select>
        {isManagedDirectAcp || backend === 'acp' ? (
          <>
            <label htmlFor="agent-runtime-acp">{uiText('agentRuntime.selector.acpLabel')}</label>
            <select
              id="agent-runtime-acp"
              aria-label={uiText('agentRuntime.selector.acpLabel')}
              value={selection?.type === 'acp' ? selection.id : ''}
              disabled={save.isPending || isManagedDirectAcp}
              onChange={(event) => void select({ type: 'acp', id: event.target.value as UUID })}
            >
              <option value="" disabled>
                {uiText('agentRuntime.selector.acpPlaceholder')}
              </option>
              {acpProviders.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </>
        ) : (
          <div className="lk-model-picker-control">
            <p>{uiText('agentRuntime.singleModel.hint')}</p>
            <details className="lk-model-picker-details">
              <summary className="lk-model-picker__open" aria-label={uiText('agentRuntime.models.expandPickerAria')}>
                <span className="lk-model-picker__open-name">{selectedModel?.name ?? uiText('agentRuntime.models.summaryEmpty')}</span>
                {selectedModel
                  ? modelPipelineTaskChips(selectedModel)
                      .filter((chip) => chip.task !== 'text-generation')
                      .slice(0, 2)
                      .map((chip) => (
                        <Chip key={chip.task} tone={chip.tone} className="lk-mono lk-model-picker__task-chip" title={chip.description}>
                          {chip.label}
                        </Chip>
                      ))
                  : null}
              </summary>
              <div className="lk-model-picker">
                <input
                  type="search"
                  className="lk-model-picker__search"
                  aria-label={uiText('agentRuntime.models.filterAria')}
                  placeholder={uiText('agentRuntime.models.searchPlaceholder', {
                    count: models.length,
                  })}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <ul className="lk-model-picker__list" aria-label={uiText('agentRuntime.models.availableAria')}>
                  {groups.map((group) => (
                    <li key={group.providerName} className="lk-model-picker__provider-group">
                      <div className="lk-model-picker__provider-label">{group.displayName}</div>
                      <ul className="lk-model-picker__provider-models" aria-label={group.displayName}>
                        {group.models.map((model) => (
                          <li key={model.id}>
                            <button
                              type="button"
                              className="lk-model-picker__option"
                              disabled={save.isPending}
                              aria-pressed={selection?.type === 'model' && selection.id === model.id}
                              onClick={() =>
                                void select({
                                  type: 'model',
                                  id: model.id as UUID,
                                })
                              }
                            >
                              <span className="lk-model-picker__option-name">{model.name}</span>
                              <span className="lk-model-picker__option-tasks">
                                {modelPipelineTaskChips(model)
                                  .filter((chip) => chip.task !== 'text-generation')
                                  .slice(0, 2)
                                  .map((chip) => (
                                    <Chip key={chip.task} tone={chip.tone} className="lk-mono lk-model-picker__task-chip" title={chip.description}>
                                      {chip.label}
                                    </Chip>
                                  ))}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                  {!groups.length ? <li>{uiText(modelsQuery.isLoading ? 'agentRuntime.models.loading' : 'agentRuntime.models.noMatch')}</li> : null}
                </ul>
              </div>
            </details>
            {selectedModel && selectedModel.provider?.name !== 'custom-models' && provider?.credentials?.length ? (
              <>
                <label htmlFor="agent-runtime-credential">{uiText('agentRuntime.singleModel.credential')}</label>
                <select
                  id="agent-runtime-credential"
                  aria-label={uiText('agentRuntime.singleModel.credential')}
                  value={selection?.credentialId ?? ''}
                  disabled={save.isPending}
                  onChange={(event) =>
                    void select({
                      type: 'model',
                      id: selectedModel.id as UUID,
                      ...(event.target.value ? { credentialId: event.target.value as UUID } : {}),
                    })
                  }
                >
                  <option value="">{uiText('agentRuntime.singleModel.primaryCredential')}</option>
                  {provider.credentials.map((credential) => (
                    <option key={credential.id} value={credential.id} disabled={!credential.configured}>
                      {credential.name}
                    </option>
                  ))}
                  {selection?.credentialId && !provider.credentials.some((credential) => credential.id === selection.credentialId) ? (
                    <option value={selection.credentialId} disabled>
                      {uiText('agentRuntime.singleModel.missingCredential')}
                    </option>
                  ) : null}
                </select>
              </>
            ) : null}
          </div>
        )}
      </section>
      {legacySequence ? <p className="lk-agent-runtime__notice">{uiText('agentRuntime.singleModel.legacySequence')}</p> : null}
      <ResourceModelsSelectorPanel
        resourceKind="agent"
        isItemLevel={false}
        packSlug="agent"
        excludeSlots={['model']}
        currentModels={(agent.capabilityModels ?? null) as DotAgentsModelsConfig | null}
        compact={Boolean(embedded)}
        isSaving={save.isPending}
        onSave={(nextModels) => void saveCapabilityModels(nextModels)}
      />
      {autoExposedPreview.toolNames.length > 0 ? (
        <p className="lk-agent-runtime__notice">
          {autoExposedPreview.activePacks.join(', ')} ({autoExposedPreview.toolNames.join(', ')})
        </p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}

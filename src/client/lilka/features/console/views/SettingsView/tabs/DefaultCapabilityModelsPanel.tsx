import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import {
  formatModelPipelineSummary,
  type ModelListItem,
  pipelineTaskDescription,
  pipelineTaskTone,
  providerDisplayName,
} from '@/client/lilka/features/console/modelPresentation';
import { handoffSettingsPath, projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import {
  CAPABILITY_MODEL_SLOTS,
  type CapabilityModelSlot,
  type DefaultCapabilityModelsMap,
  SLOT_REQUIRED_CAPABILITY,
} from '@/shared/models/capability-defaults.schema';
import { slotSupportsLocalDownload } from '@/shared/models/local-downloadable-models';
import { modelHasCapability } from '@/shared/models/model-capabilities';
import { listSlotRelatedTools, SLOT_PIPELINE_TASKS, SLOT_PRIMARY_PACK } from '@/shared/models/model-pipeline-tasks';
import styles from './DefaultCapabilityModelsPanel.module.css';
import { LocalModelDownloadDialog } from './LocalModelDownloadDialog';

type SlotDescriptor = {
  slot: CapabilityModelSlot;
  label: string;
  icon: IconName;
  ctxName: string;
  hint: string;
};

type SlotGroup = {
  id: string;
  title: string;
  description: string;
  slots: readonly SlotDescriptor[];
};

type SlotDraftEntry = { modelId: string; credentialId: string };
type SlotDraftMap = Record<CapabilityModelSlot, SlotDraftEntry>;
type SimpleToolRow = { id: string; name: string; group?: { slug: string } | null };
type ProviderCredentialRow = { id: string; name: string; configured: boolean };
type ProviderWithCredentials = { id: string; credentials?: ProviderCredentialRow[] };

type RawPermission = {
  kind: ToolCallPermissionKind;
  toolId?: string | null;
  mcpId?: string | null;
  skillId?: string | null;
  advisorAgentId?: string | null;
  advisorPolicy?: unknown;
};

type SerializedPermission =
  | { kind: ToolCallPermissionKind.TOOL; toolId: string }
  | { kind: ToolCallPermissionKind.MCP; mcpId: string }
  | { kind: ToolCallPermissionKind.SKILL; skillId: string }
  | { kind: ToolCallPermissionKind.ADVISOR; advisorAgentId: string; advisorPolicy: never };

function emptyDraft(): SlotDraftMap {
  return {
    decisions: { modelId: '', credentialId: '' },
    embeddings: { modelId: '', credentialId: '' },
    transcription: { modelId: '', credentialId: '' },
    transcriptCleanup: { modelId: '', credentialId: '' },
    imageGeneration: { modelId: '', credentialId: '' },
    imageInput: { modelId: '', credentialId: '' },
    audioGeneration: { modelId: '', credentialId: '' },
    audioInput: { modelId: '', credentialId: '' },
    videoGeneration: { modelId: '', credentialId: '' },
    videoInput: { modelId: '', credentialId: '' },
    live: { modelId: '', credentialId: '' },
  };
}

function toSlotDraftEntry(modelId?: string | null, credentialId?: string | null): SlotDraftEntry {
  return { modelId: modelId ?? '', credentialId: credentialId ?? '' };
}

function hydrateDraft(
  defaults: DefaultCapabilityModelsMap | null | undefined,
  legacy?: {
    transcriptionModelId?: string | null;
    transcriptionCredentialId?: string | null;
    embeddingModelId?: string | null;
    embeddingCredentialId?: string | null;
  },
): SlotDraftMap {
  const draft = emptyDraft();
  for (const slot of CAPABILITY_MODEL_SLOTS) {
    const entry = defaults?.[slot];
    if (entry?.modelId) draft[slot] = toSlotDraftEntry(entry.modelId, entry.credentialId);
  }
  draft.transcription = draft.transcription.modelId ? draft.transcription : toSlotDraftEntry(legacy?.transcriptionModelId, legacy?.transcriptionCredentialId);
  draft.embeddings = draft.embeddings.modelId ? draft.embeddings : toSlotDraftEntry(legacy?.embeddingModelId, legacy?.embeddingCredentialId);
  return draft;
}

const PERMISSION_SERIALIZERS: Partial<Record<ToolCallPermissionKind, (perm: RawPermission) => SerializedPermission | null>> = {
  [ToolCallPermissionKind.TOOL]: (perm) => (perm.toolId ? { kind: ToolCallPermissionKind.TOOL, toolId: perm.toolId } : null),
  [ToolCallPermissionKind.MCP]: (perm) => (perm.mcpId ? { kind: ToolCallPermissionKind.MCP, mcpId: perm.mcpId } : null),
  [ToolCallPermissionKind.SKILL]: (perm) => (perm.skillId ? { kind: ToolCallPermissionKind.SKILL, skillId: perm.skillId } : null),
  [ToolCallPermissionKind.ADVISOR]: (perm) =>
    perm.advisorAgentId
      ? { kind: ToolCallPermissionKind.ADVISOR, advisorAgentId: perm.advisorAgentId, advisorPolicy: (perm.advisorPolicy ?? null) as never }
      : null,
};

function serializeAgentPermissions(agent: AgentResponse, additionalToolIds: readonly string[]): SerializedPermission[] {
  const existing = (agent.toolCallPermissions ?? []) as RawPermission[];
  const existingToolIds = new Set(existing.filter((p) => p.kind === ToolCallPermissionKind.TOOL && p.toolId).map((p) => p.toolId as string));
  const preserved = existing.map((perm) => PERMISSION_SERIALIZERS[perm.kind]?.(perm) ?? null).filter((entry): entry is SerializedPermission => entry !== null);
  const additions: SerializedPermission[] = additionalToolIds
    .filter((id) => !existingToolIds.has(id))
    .map((toolId) => ({ kind: ToolCallPermissionKind.TOOL, toolId }));
  return [...preserved, ...additions];
}

function buildSlotGroups(): readonly SlotGroup[] {
  return [
    {
      id: 'cognition',
      title: uiText('models.defaults.groupCognitionTitle'),
      description: uiText('models.defaults.groupCognitionDescription'),
      slots: [
        {
          slot: 'decisions',
          label: uiText('models.defaults.slot.decisions'),
          icon: 'Sparkles',
          ctxName: 'ctx.decisions',
          hint: uiText('models.defaults.slotHint.decisions'),
        },
        {
          slot: 'embeddings',
          label: uiText('models.defaults.slot.embeddings'),
          icon: 'Search',
          ctxName: 'ctx.embeddings',
          hint: uiText('models.defaults.slotHint.embeddings'),
        },
        {
          slot: 'transcription',
          label: uiText('models.defaults.slot.transcription'),
          icon: 'Mic',
          ctxName: 'ctx.transcription',
          hint: uiText('models.defaults.slotHint.transcription'),
        },
        {
          slot: 'transcriptCleanup',
          label: uiText('models.defaults.slot.transcriptCleanup'),
          icon: 'Sparkles',
          ctxName: 'cleanup',
          hint: uiText('models.defaults.slotHint.transcriptCleanup'),
        },
      ],
    },
    {
      id: 'media',
      title: uiText('models.defaults.groupMediaTitle'),
      description: uiText('models.defaults.groupMediaDescription'),
      slots: [
        {
          slot: 'imageGeneration',
          label: uiText('models.defaults.slot.imageGeneration'),
          icon: 'Image',
          ctxName: 'ctx.image',
          hint: uiText('models.defaults.slotHint.imageGeneration'),
        },
        {
          slot: 'imageInput',
          label: uiText('models.defaults.slot.imageInput'),
          icon: 'Eye',
          ctxName: 'ctx.vision',
          hint: uiText('models.defaults.slotHint.imageInput'),
        },
        {
          slot: 'audioGeneration',
          label: uiText('models.defaults.slot.audioGeneration'),
          icon: 'Music',
          ctxName: 'ctx.audio',
          hint: uiText('models.defaults.slotHint.audioGeneration'),
        },
        {
          slot: 'audioInput',
          label: uiText('models.defaults.slot.audioInput'),
          icon: 'Mic',
          ctxName: 'ctx.audioInput',
          hint: uiText('models.defaults.slotHint.audioInput'),
        },
        {
          slot: 'videoGeneration',
          label: uiText('models.defaults.slot.videoGeneration'),
          icon: 'Video',
          ctxName: 'ctx.video',
          hint: uiText('models.defaults.slotHint.videoGeneration'),
        },
        {
          slot: 'videoInput',
          label: uiText('models.defaults.slot.videoInput'),
          icon: 'Film',
          ctxName: 'ctx.videoInput',
          hint: uiText('models.defaults.slotHint.videoInput'),
        },
        {
          slot: 'live',
          label: uiText('models.defaults.slot.live'),
          icon: 'Activity',
          ctxName: 'ctx.live',
          hint: uiText('models.defaults.slotHint.live'),
        },
      ],
    },
  ];
}

function groupModelsByCapabilitySlot(catalogModels: readonly ModelListItem[]): Record<CapabilityModelSlot, ModelListItem[]> {
  const map = {} as Record<CapabilityModelSlot, ModelListItem[]>;
  for (const slot of CAPABILITY_MODEL_SLOTS) {
    const cap = SLOT_REQUIRED_CAPABILITY[slot];
    map[slot] = catalogModels
      .filter((model) => modelHasCapability(model, cap))
      .sort((left, right) => {
        const providerCmp = providerDisplayName(left.provider?.name).localeCompare(providerDisplayName(right.provider?.name));
        return providerCmp !== 0 ? providerCmp : left.name.localeCompare(right.name);
      });
  }
  return map;
}

function defaultTargetAgentId(agents: readonly AgentResponse[]): string {
  if (agents.length === 0) return '';
  const globalDefault = agents.find((agent) => agent.name.toLowerCase() === 'lilkagent' && !agent.scopeProjectId);
  return (globalDefault ?? agents[0]).id;
}

function collectAgentToolIds(agent: AgentResponse | null): Set<string> {
  const perms = (agent?.toolCallPermissions ?? []) as RawPermission[];
  return new Set(perms.filter((perm) => perm.kind === ToolCallPermissionKind.TOOL && perm.toolId).map((perm) => perm.toolId as string));
}

function buildCapabilityDefaultsPayload(draft: SlotDraftMap): DefaultCapabilityModelsMap {
  const payload: DefaultCapabilityModelsMap = {};
  for (const slot of CAPABILITY_MODEL_SLOTS) {
    const entry = draft[slot];
    payload[slot] = entry.modelId ? { modelId: entry.modelId, credentialId: entry.credentialId || null } : null;
  }
  return payload;
}

function formatSlotModelOption(model: ModelListItem): string {
  const taskSummary = formatModelPipelineSummary(model);
  return `${providerDisplayName(model.provider?.name)} / ${model.name}${taskSummary ? ` ${taskSummary}` : ''}`;
}

const CREDENTIAL_FREE_LOCAL_PROVIDERS = new Set(['whisper-local', 'local-onnx']);

function resolveSlotCredentials(selectedModel: ModelListItem | null, providersById: ReadonlyMap<string, ProviderWithCredentials>): ProviderCredentialRow[] {
  const provider = selectedModel?.provider;
  if (!provider?.id || CREDENTIAL_FREE_LOCAL_PROVIDERS.has(provider.name)) return [];
  return (providersById.get(provider.id)?.credentials ?? []).filter((cred) => cred.configured);
}

function resolveSlotToolState(slot: CapabilityModelSlot, toolsByName: ReadonlyMap<string, SimpleToolRow>, targetAgentToolIds: ReadonlySet<string>) {
  const relatedTools = listSlotRelatedTools(slot);
  const slugs = relatedTools.map((tool) => tool.slug);
  const persistedIds = slugs.map((slug) => toolsByName.get(slug)?.id).filter((id): id is string => Boolean(id));
  const allGranted = persistedIds.length > 0 && persistedIds.every((id) => targetAgentToolIds.has(id));
  return { slugs, hasPersistedTools: persistedIds.length > 0, allGranted };
}

function SlotQuickEnableFooter({
  slot,
  targetAgent,
  allGranted,
  enabling,
  onEnable,
}: {
  slot: CapabilityModelSlot;
  targetAgent: AgentResponse;
  allGranted: boolean;
  enabling: boolean;
  onEnable: () => void;
}) {
  return (
    <div className={styles.slotActionRow}>
      {allGranted ? (
        <Chip tone="ok">{uiText('models.defaults.packEnabledOnAgent', { value0: targetAgent.name })}</Chip>
      ) : (
        <Button type="button" size="sm" variant="ghost" disabled={enabling} leftIcon={<Icon name="Plus" size="sm" />} onClick={onEnable}>
          {enabling
            ? uiText('models.defaults.enablingPack')
            : uiText('models.defaults.enablePackAction', { value0: SLOT_PRIMARY_PACK[slot], value1: targetAgent.name })}
        </Button>
      )}
    </div>
  );
}

function SlotCredentialSelect({
  label,
  value,
  credentials,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  credentials: readonly ProviderCredentialRow[];
  disabled: boolean;
  onChange: (credentialId: string) => void;
}) {
  if (credentials.length === 0) return null;
  return (
    <FormSelect
      label={uiText('agentRuntime.singleModel.credential')}
      aria-label={`${label} credential`}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{uiText('agentRuntime.singleModel.primaryCredential')}</option>
      {credentials.map((cred) => (
        <option key={cred.id} value={cred.id}>
          {cred.name}
        </option>
      ))}
    </FormSelect>
  );
}

function SlotToolsPreview({ slugs }: { slugs: readonly string[] }) {
  if (slugs.length === 0) return null;
  return (
    <div className={styles.slotToolsRow}>
      <span>{uiText('models.defaults.toolsPoweredLabel')}:</span>
      {slugs.map((slug) => (
        <code key={slug} className={`lk-mono ${styles.slotToolTag}`}>
          {slug}
        </code>
      ))}
    </div>
  );
}

function AgentQuickBar({
  agents,
  selectedAgentId,
  disabled,
  onChange,
}: {
  agents: readonly AgentResponse[];
  selectedAgentId: string;
  disabled: boolean;
  onChange: (agentId: string) => void;
}) {
  return (
    <div className={styles.agentQuickBar}>
      <Inline gap={8} align="center">
        <Icon name="Agents" size="sm" />
        <Text as="span" size={12} weight={600}>
          {uiText('models.defaults.targetAgentLabel')}
        </Text>
      </Inline>
      <FormSelect
        label=""
        aria-label={uiText('models.defaults.targetAgentLabel')}
        value={selectedAgentId}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {agents.map((agent) => (
          <option key={agent.id} value={agent.id}>
            {agent.name}
          </option>
        ))}
      </FormSelect>
    </div>
  );
}

function CapabilitySlotCard({
  item,
  options,
  current,
  credentials,
  savingSettings,
  targetAgent,
  toolsByName,
  targetAgentToolIds,
  canEnablePack,
  enabling,
  onModelChange,
  onCredentialChange,
  onEnablePack,
  onOpenLocalDownload,
}: {
  item: SlotDescriptor;
  options: readonly ModelListItem[];
  current: SlotDraftEntry;
  credentials: readonly ProviderCredentialRow[];
  savingSettings: boolean;
  targetAgent: AgentResponse | null;
  toolsByName: ReadonlyMap<string, SimpleToolRow>;
  targetAgentToolIds: ReadonlySet<string>;
  canEnablePack: boolean;
  enabling: boolean;
  onModelChange: (modelId: string) => void;
  onCredentialChange: (credentialId: string) => void;
  onEnablePack: () => void;
  onOpenLocalDownload: () => void;
}) {
  const { slugs, hasPersistedTools, allGranted } = resolveSlotToolState(item.slot, toolsByName, targetAgentToolIds);
  const showQuickEnable = Boolean(current.modelId && targetAgent && hasPersistedTools && canEnablePack);
  const hintText = options.length === 0 ? uiText('models.defaults.noEligibleModels') : item.hint;
  const canDownloadLocal = slotSupportsLocalDownload(item.slot);

  return (
    <div className={styles.slotCard}>
      <div className={styles.slotTop}>
        <span className={styles.slotTitle}>
          <Icon name={item.icon} size="sm" />
          {item.label}
        </span>
        <Chip className="lk-mono">{item.ctxName}</Chip>
      </div>
      <div className={styles.slotMetaRow}>
        {SLOT_PIPELINE_TASKS[item.slot].map((task) => (
          <Chip key={task} tone={pipelineTaskTone(task)} className="lk-mono" title={pipelineTaskDescription(task)}>
            {task}
          </Chip>
        ))}
      </div>
      <FormSelect label="" aria-label={item.label} value={current.modelId} disabled={savingSettings} onChange={(event) => onModelChange(event.target.value)}>
        <option value="">{uiText('models.defaults.unconfiguredOption')}</option>
        {options.map((model) => (
          <option key={model.id} value={model.id}>
            {formatSlotModelOption(model)}
          </option>
        ))}
      </FormSelect>
      {canDownloadLocal ? (
        <Button type="button" size="sm" variant="default" leftIcon={<Icon name="Download" size="sm" />} onClick={onOpenLocalDownload}>
          {uiText('localModels.action.downloadAndUseLocal')}
        </Button>
      ) : null}
      <SlotCredentialSelect label={item.label} value={current.credentialId} credentials={credentials} disabled={savingSettings} onChange={onCredentialChange} />
      <SlotToolsPreview slugs={slugs} />
      <div className={styles.slotHint}>{hintText}</div>
      {showQuickEnable && targetAgent ? (
        <SlotQuickEnableFooter slot={item.slot} targetAgent={targetAgent} allGranted={allGranted} enabling={enabling} onEnable={onEnablePack} />
      ) : null}
    </div>
  );
}

function SlotGroupSection({
  group,
  modelsBySlot,
  draft,
  providersById,
  savingSettings,
  targetAgent,
  toolsByName,
  targetAgentToolIds,
  canEnablePack,
  enablingSlot,
  onSlotChange,
  onEnablePack,
  onOpenLocalDownload,
}: {
  group: SlotGroup;
  modelsBySlot: Record<CapabilityModelSlot, ModelListItem[]>;
  draft: SlotDraftMap;
  providersById: ReadonlyMap<string, ProviderWithCredentials>;
  savingSettings: boolean;
  targetAgent: AgentResponse | null;
  toolsByName: ReadonlyMap<string, SimpleToolRow>;
  targetAgentToolIds: ReadonlySet<string>;
  canEnablePack: boolean;
  enablingSlot: CapabilityModelSlot | null;
  onSlotChange: (slot: CapabilityModelSlot, entry: SlotDraftEntry) => void;
  onEnablePack: (slot: CapabilityModelSlot) => void;
  onOpenLocalDownload: (slot: CapabilityModelSlot) => void;
}) {
  return (
    <section className={styles.sectionCard}>
      <div className={styles.sectionHeader}>
        <Text as="div" size={13} weight={600}>
          {group.title}
        </Text>
        <Text as="div" size={11} tone="muted">
          {group.description}
        </Text>
      </div>
      <div className={styles.slotGrid}>
        {group.slots.map((item) => {
          const options = modelsBySlot[item.slot];
          const current = draft[item.slot];
          const selectedModel = options.find((m) => m.id === current.modelId) ?? null;
          return (
            <CapabilitySlotCard
              key={item.slot}
              item={item}
              options={options}
              current={current}
              credentials={resolveSlotCredentials(selectedModel, providersById)}
              savingSettings={savingSettings}
              targetAgent={targetAgent}
              toolsByName={toolsByName}
              targetAgentToolIds={targetAgentToolIds}
              canEnablePack={canEnablePack}
              enabling={enablingSlot === item.slot}
              onModelChange={(modelId) => onSlotChange(item.slot, { modelId, credentialId: '' })}
              onCredentialChange={(credentialId) => onSlotChange(item.slot, { ...current, credentialId })}
              onEnablePack={() => onEnablePack(item.slot)}
              onOpenLocalDownload={() => onOpenLocalDownload(item.slot)}
            />
          );
        })}
      </div>
    </section>
  );
}

function useQuickAgentPackEnabler() {
  const utils = trpc.useUtils();
  const agentsQuery = trpc.agentRouter?.queryAgents?.useQuery?.(undefined, { staleTime: 30_000 });
  const toolsQuery = trpc.toolRouter?.queryTools?.useQuery?.(undefined, { staleTime: 30_000 });
  const updateAgentPermissions = trpc.agentRouter?.updateAgent?.useMutation?.({
    onSuccess: () => {
      void utils.agentRouter?.queryAgents?.invalidate?.();
      void utils.toolRouter?.queryCapabilityCatalog?.invalidate?.();
    },
  });

  const agents = useMemo(() => (agentsQuery?.data ?? []) as AgentResponse[], [agentsQuery?.data]);
  const toolsList = useMemo(() => (toolsQuery?.data ?? []) as SimpleToolRow[], [toolsQuery?.data]);
  const toolsByName = useMemo(() => new Map(toolsList.map((tool) => [tool.name, tool])), [toolsList]);

  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [enablingSlot, setEnablingSlot] = useState<CapabilityModelSlot | null>(null);
  const [packNotice, setPackNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedAgentId && agents.length > 0) setSelectedAgentId(defaultTargetAgentId(agents));
  }, [agents, selectedAgentId]);

  const targetAgent = useMemo(() => agents.find((agent) => agent.id === selectedAgentId) ?? null, [agents, selectedAgentId]);
  const targetAgentToolIds = useMemo(() => collectAgentToolIds(targetAgent), [targetAgent]);

  const enablePackForSlot = async (slot: CapabilityModelSlot) => {
    if (!targetAgent || !updateAgentPermissions) return;
    const toolIds = listSlotRelatedTools(slot)
      .map((item) => toolsByName.get(item.slug)?.id)
      .filter((id): id is string => Boolean(id));
    if (toolIds.length === 0) return;

    setEnablingSlot(slot);
    setPackNotice(null);
    try {
      await updateAgentPermissions.mutateAsync({ id: targetAgent.id, toolCallPermissions: serializeAgentPermissions(targetAgent, toolIds) });
      setPackNotice(uiText('models.defaults.packEnabledNotice', { value0: SLOT_PRIMARY_PACK[slot], value1: targetAgent.name }));
    } finally {
      setEnablingSlot(null);
    }
  };

  return {
    agents,
    hasQuickBar: agents.length > 0 && toolsList.length > 0,
    selectedAgentId,
    selectAgent: (id: string) => {
      setPackNotice(null);
      setSelectedAgentId(id);
    },
    targetAgent,
    toolsByName,
    targetAgentToolIds,
    canEnablePack: Boolean(updateAgentPermissions),
    enablingSlot,
    packNotice,
    enablePackForSlot,
  };
}

function DefaultsFooterActions({
  dirty,
  canSave,
  saving,
  savedNotice,
  errorMessage,
  onSave,
}: {
  dirty: boolean;
  canSave: boolean;
  saving: boolean;
  savedNotice: boolean;
  errorMessage?: string;
  onSave: () => void;
}) {
  const navigate = useNavigate();
  return (
    <>
      <Inline gap={8} align="center" wrap>
        <Button variant="primary" size="sm" disabled={!dirty || !canSave || saving} onClick={onSave}>
          {saving ? uiText('models.defaults.saving') : uiText('models.defaults.save')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => navigate(handoffSettingsPath('transcription'))} leftIcon={<Icon name="Mic" size="sm" />}>
          {uiText('models.defaults.openTranscriptionSettings')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => navigate(projectsHubPath('console', 'knowledge'))} leftIcon={<Icon name="Search" size="sm" />}>
          {uiText('models.defaults.openKnowledgeLabs')}
        </Button>
      </Inline>

      {savedNotice && !dirty ? (
        <InlineStatus tone="success" compact>
          {uiText('models.defaults.saved')}
        </InlineStatus>
      ) : null}
      {errorMessage ? (
        <InlineStatus tone="error" compact>
          {errorMessage}
        </InlineStatus>
      ) : null}
    </>
  );
}

export function DefaultCapabilityModelsPanel({ catalogModels }: { catalogModels: readonly ModelListItem[] }) {
  const utils = trpc.useUtils();
  const settingsQuery = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const providersQuery = trpc.providerRouter.queryProviders.useQuery(undefined, { staleTime: 30_000 });
  const quickPack = useQuickAgentPackEnabler();

  const updateSettings = trpc.userSettingsRouter.updateUserSettings.useMutation({
    onSuccess: () => {
      void utils.userSettingsRouter.queryUserSettings.invalidate();
      void utils.knowledgeLabsRouter.getEmbeddingSettings.invalidate();
      setSavedNotice(true);
    },
  });

  const persisted = useMemo(
    () =>
      hydrateDraft(settingsQuery.data?.defaultCapabilityModels, {
        transcriptionModelId: settingsQuery.data?.transcriptionModelId,
        transcriptionCredentialId: settingsQuery.data?.transcriptionCredentialId,
        embeddingModelId: settingsQuery.data?.embeddingModelId,
        embeddingCredentialId: settingsQuery.data?.embeddingCredentialId,
      }),
    [settingsQuery.data],
  );
  const persistedKey = JSON.stringify(persisted);

  const [draft, setDraft] = useState<SlotDraftMap>(persisted);
  const [savedNotice, setSavedNotice] = useState(false);
  const [downloadSlot, setDownloadSlot] = useState<CapabilityModelSlot | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: sync draft only when persisted slot values actually change.
  useEffect(() => {
    setDraft(persisted);
  }, [persistedKey]);

  const providersById = useMemo(() => new Map((providersQuery.data ?? []).map((p) => [p.id, p as ProviderWithCredentials])), [providersQuery.data]);
  const modelsBySlot = useMemo(() => groupModelsByCapabilitySlot(catalogModels), [catalogModels]);
  const groups = useMemo(buildSlotGroups, []);
  const dirty = CAPABILITY_MODEL_SLOTS.some(
    (slot) => draft[slot].modelId !== persisted[slot].modelId || draft[slot].credentialId !== persisted[slot].credentialId,
  );

  const handleSave = () => {
    if (!settingsQuery.data) return;
    setSavedNotice(false);
    updateSettings.mutate({ id: settingsQuery.data.id, defaultCapabilityModels: buildCapabilityDefaultsPayload(draft) });
  };

  const handleSlotChange = (slot: CapabilityModelSlot, entry: SlotDraftEntry) => {
    setSavedNotice(false);
    setDraft((prev) => ({ ...prev, [slot]: entry }));
  };

  if (settingsQuery.isLoading) {
    return <InlineStatus compact>{uiText('console.loading.preferences.1c0f4e')}</InlineStatus>;
  }

  return (
    <div className={styles.root}>
      {quickPack.hasQuickBar ? (
        <AgentQuickBar
          agents={quickPack.agents}
          selectedAgentId={quickPack.selectedAgentId}
          disabled={Boolean(quickPack.enablingSlot)}
          onChange={quickPack.selectAgent}
        />
      ) : null}

      {quickPack.packNotice ? (
        <InlineStatus tone="success" compact>
          {quickPack.packNotice}
        </InlineStatus>
      ) : null}

      {groups.map((group) => (
        <SlotGroupSection
          key={group.id}
          group={group}
          modelsBySlot={modelsBySlot}
          draft={draft}
          providersById={providersById}
          savingSettings={updateSettings.isPending}
          targetAgent={quickPack.targetAgent}
          toolsByName={quickPack.toolsByName}
          targetAgentToolIds={quickPack.targetAgentToolIds}
          canEnablePack={quickPack.canEnablePack}
          enablingSlot={quickPack.enablingSlot}
          onSlotChange={handleSlotChange}
          onEnablePack={(slot) => void quickPack.enablePackForSlot(slot)}
          onOpenLocalDownload={(slot) => setDownloadSlot(slot)}
        />
      ))}

      <DefaultsFooterActions
        dirty={dirty}
        canSave={Boolean(settingsQuery.data)}
        saving={updateSettings.isPending}
        savedNotice={savedNotice}
        errorMessage={updateSettings.isError ? updateSettings.error.message : undefined}
        onSave={handleSave}
      />

      <LocalModelDownloadDialog open={Boolean(downloadSlot)} slot={downloadSlot ?? 'embeddings'} onClose={() => setDownloadSlot(null)} />
    </div>
  );
}

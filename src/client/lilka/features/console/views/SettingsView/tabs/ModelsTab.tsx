import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import {
  formatContextWindow,
  formatLastSyncLabel,
  formatSyncSummary,
  isSubscriptionModel,
  type ModelInteractionKind,
  type ModelListItem,
  modelMetadataBadge,
  modelMetadataStatus,
  modelPipelineTaskChips,
  modelSearchableCapabilitiesText,
  pipelineTaskDescription,
  pipelineTaskTone,
  providerDisplayName,
} from '@/client/lilka/features/console/modelPresentation';
import { LilkaFreeWizard } from '@/client/lilka/features/console/views/AiView/LilkaFreeWizard';
import { projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { CAPABILITY_MODEL_SLOTS, type CapabilityModelSlot, SLOT_REQUIRED_CAPABILITY } from '@/shared/models/capability-defaults.schema';
import {
  inferInteractionKindFromModalities,
  type MediaDirectionFilter,
  type ModelCatalogCategory,
  modelHasCapability,
  modelMatchesCatalogCategory,
  normalizeModalityList,
} from '@/shared/models/model-capabilities';
import {
  listDisplayPipelineTasks,
  MODEL_PIPELINE_TASK_PRESETS,
  type ModelPipelineTask,
  modelMatchesPipelineTask,
  resolveModelPipelineTasks,
} from '@/shared/models/model-pipeline-tasks';
import { CustomModelsSettings } from './CustomModelsSettings';
import { DefaultCapabilityModelsPanel } from './DefaultCapabilityModelsPanel';
import styles from './ModelsTab.module.css';

type ModelGroup = {
  key: string;
  providerName: string;
  models: ModelListItem[];
};

type ModelsTabId = ModelCatalogCategory | 'defaults';

const MEDIA_CATEGORIES = new Set<ModelCatalogCategory>(['image', 'audio', 'video']);

const INPUT_MODALITY_OPTIONS: readonly { value: string; labelKey: string }[] = [
  { value: 'text', labelKey: 'models.capabilities.modality.text' },
  { value: 'image', labelKey: 'models.capabilities.modality.image' },
  { value: 'audio', labelKey: 'models.capabilities.modality.audio' },
  { value: 'video', labelKey: 'models.capabilities.modality.video' },
  { value: 'file', labelKey: 'models.capabilities.modality.file' },
];

const OUTPUT_MODALITY_OPTIONS: readonly { value: string; labelKey: string }[] = [
  { value: 'text', labelKey: 'models.capabilities.modality.text' },
  { value: 'image', labelKey: 'models.capabilities.modality.image' },
  { value: 'audio', labelKey: 'models.capabilities.modality.audio' },
  { value: 'video', labelKey: 'models.capabilities.modality.video' },
  { value: 'transcription', labelKey: 'models.capabilities.modality.transcription' },
  { value: 'embedding', labelKey: 'models.capabilities.modality.embedding' },
  { value: 'decision:choice', labelKey: 'models.capabilities.modality.decisions' },
];

const KIND_PRESETS: readonly {
  kind: ModelInteractionKind;
  labelKey: string;
  defaultInputs: string[];
  defaultOutputs: string[];
}[] = [
  { kind: 'generative', labelKey: 'models.catalog.kind.generative', defaultInputs: ['text'], defaultOutputs: ['text'] },
  { kind: 'media', labelKey: 'models.catalog.kind.media', defaultInputs: ['text'], defaultOutputs: ['image'] },
  { kind: 'choice', labelKey: 'models.catalog.kind.choice', defaultInputs: ['text'], defaultOutputs: ['decision:choice', 'decision:noul', 'decision:score'] },
  { kind: 'embedding', labelKey: 'models.catalog.kind.embedding', defaultInputs: ['text'], defaultOutputs: ['embedding'] },
  { kind: 'transcription', labelKey: 'models.catalog.kind.transcription', defaultInputs: ['audio'], defaultOutputs: ['text', 'transcription'] },
];

function defaultModalitiesForTab(tab: ModelCatalogCategory): {
  kind: ModelInteractionKind;
  inputs: string[];
  outputs: string[];
} {
  switch (tab) {
    case 'decisions':
      return { kind: 'choice', inputs: ['text'], outputs: ['decision:choice', 'decision:noul', 'decision:score'] };
    case 'embeddings':
      return { kind: 'embedding', inputs: ['text'], outputs: ['embedding'] };
    case 'transcription':
      return { kind: 'transcription', inputs: ['audio'], outputs: ['text', 'transcription'] };
    case 'image':
      return { kind: 'media', inputs: ['text'], outputs: ['image'] };
    case 'audio':
      return { kind: 'media', inputs: ['text'], outputs: ['audio'] };
    case 'video':
      return { kind: 'media', inputs: ['text', 'image'], outputs: ['video'] };
    default:
      return { kind: 'generative', inputs: ['text'], outputs: ['text'] };
  }
}

function toggleModality(list: readonly string[], value: string): string[] {
  const normalized = normalizeModalityList(list);
  if (value === 'decision:choice') {
    const hasDecisions = normalized.some((item) => item.startsWith('decision:'));
    if (hasDecisions) return normalized.filter((item) => !item.startsWith('decision:'));
    return [...normalized, 'decision:choice', 'decision:noul', 'decision:score'];
  }
  return normalized.includes(value) ? normalized.filter((item) => item !== value) : [...normalized, value];
}

function hasModalitySelected(list: readonly string[], value: string): boolean {
  const normalized = normalizeModalityList(list);
  if (value === 'decision:choice') return normalized.some((item) => item.startsWith('decision:'));
  return normalized.includes(value);
}

const VALID_TABS = new Set<ModelsTabId>(['text', 'image', 'audio', 'video', 'transcription', 'decisions', 'embeddings', 'defaults']);

function parseTabParam(raw: string | null): ModelsTabId {
  return raw && VALID_TABS.has(raw as ModelsTabId) ? (raw as ModelsTabId) : 'text';
}

export function ModelsTab() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const utils = trpc.useUtils();
  const models = trpc.modelRouter.queryModels.useQuery();
  const providers = trpc.providerRouter.queryProviders.useQuery();
  const userSettings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const syncAccountModels = trpc.modelRouter.syncAccountModels.useMutation();
  const syncAll = trpc.providerRouter.syncAllModels.useMutation({
    onSuccess: async (result) => {
      setLastSyncAt(result.syncedAt ? new Date(result.syncedAt) : new Date());
      setLastSyncSynced(result.synced);
      setLastSyncFailedCount(result.failed.length);
      try {
        await syncAccountModels.mutateAsync();
      } catch {
        // Account re-discovery failures are surfaced via the connection status; keep the sync flow going.
      }
      void utils.modelRouter.queryModels.invalidate();
      void utils.userSettingsRouter.queryUserSettings.invalidate();
    },
  });
  const createModel = trpc.modelRouter.createModel.useMutation({
    onSuccess: () => {
      setShowAddForm(false);
      setNewModelName('');
      setNewModelError(null);
      void utils.modelRouter.queryModels.invalidate();
    },
  });
  const updateModel = trpc.modelRouter.updateModel.useMutation({
    onSuccess: () => utils.modelRouter.queryModels.invalidate(),
  });
  const updateUserSettings = trpc.userSettingsRouter.updateUserSettings.useMutation({
    onSuccess: () => {
      void utils.userSettingsRouter.queryUserSettings.invalidate();
      void utils.knowledgeLabsRouter.getEmbeddingSettings.invalidate();
    },
  });
  const deleteModel = trpc.modelRouter.deleteModel.useMutation({
    onSuccess: () => {
      setPendingDelete(null);
      setEditingModelId(null);
      void utils.modelRouter.queryModels.invalidate();
      void utils.agentRouter.queryAgents.invalidate();
      void utils.userSettingsRouter.queryUserSettings.invalidate();
    },
  });

  const [activeTab, setActiveTab] = useState<ModelsTabId>(() => parseTabParam(searchParams.get('tab')));
  const [mediaDirection, setMediaDirection] = useState<MediaDirectionFilter>('all');
  const [activePipelineTask, setActivePipelineTask] = useState<ModelPipelineTask | 'all'>('all');
  const [modelSearch, setModelSearch] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newProviderId, setNewProviderId] = useState('');
  const [newModelName, setNewModelName] = useState('');
  const [newModelKind, setNewModelKind] = useState<ModelInteractionKind>('generative');
  const [newInputs, setNewInputs] = useState<string[]>(['text']);
  const [newOutputs, setNewOutputs] = useState<string[]>(['text']);
  const [newPipelineTag, setNewPipelineTag] = useState<string>('');
  const [newModelError, setNewModelError] = useState<string | null>(null);

  const [pendingDelete, setPendingDelete] = useState<ModelListItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editKind, setEditKind] = useState<ModelInteractionKind>('generative');
  const [editInputs, setEditInputs] = useState<string[]>([]);
  const [editOutputs, setEditOutputs] = useState<string[]>([]);
  const [editPipelineTag, setEditPipelineTag] = useState<string>('');
  const [editError, setEditError] = useState<string | null>(null);
  const [defaultQuickNotice, setDefaultQuickNotice] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const [lastSyncSynced, setLastSyncSynced] = useState<number | null>(null);
  const [lastSyncFailedCount, setLastSyncFailedCount] = useState<number | null>(null);
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [pricingDraft, setPricingDraft] = useState({
    input: '',
    output: '',
    cachedInput: '',
  });

  const tabParam = searchParams.get('tab');
  useEffect(() => {
    if (!tabParam) return;
    const parsed = parseTabParam(tabParam);
    setActiveTab(parsed);
    setActivePipelineTask('all');
  }, [tabParam]);

  useEffect(() => {
    if (!userSettings.data?.lastModelsSyncAt) return;
    setLastSyncAt(new Date(userSettings.data.lastModelsSyncAt));
    setLastSyncSynced(userSettings.data.lastModelsSyncedCount ?? 0);
    setLastSyncFailedCount(userSettings.data.lastModelsSyncFailedCount ?? 0);
  }, [userSettings.data?.lastModelsSyncAt, userSettings.data?.lastModelsSyncedCount, userSettings.data?.lastModelsSyncFailedCount]);

  const categories = useMemo(
    (): readonly {
      id: ModelCatalogCategory;
      label: string;
      icon: IconName;
      description: string;
      emptyTitle: string;
      emptyDescription: string;
      placeholder: string;
    }[] => [
      {
        id: 'text',
        label: uiText('models.catalog.tab.text'),
        icon: 'Model',
        description: uiText('models.catalog.tabDesc.text'),
        emptyTitle: uiText('models.catalog.emptyTitle.text'),
        emptyDescription: uiText('models.catalog.emptyDesc.text'),
        placeholder: 'ex.: gpt-4o-mini, claude-sonnet-4-5, gemini-2.5-flash',
      },
      {
        id: 'image',
        label: uiText('models.catalog.tab.image'),
        icon: 'Image',
        description: uiText('models.catalog.tabDesc.image'),
        emptyTitle: uiText('models.catalog.emptyTitle.image'),
        emptyDescription: uiText('models.catalog.emptyDesc.image'),
        placeholder: 'ex.: gpt-image-1, imagen-3.0-generate-002, gemini-2.5-flash-image',
      },
      {
        id: 'audio',
        label: uiText('models.catalog.tab.audio'),
        icon: 'Music',
        description: uiText('models.catalog.tabDesc.audio'),
        emptyTitle: uiText('models.catalog.emptyTitle.audio'),
        emptyDescription: uiText('models.catalog.emptyDesc.audio'),
        placeholder: 'ex.: gpt-4o-mini-tts, tts-1, gemini-2.5-flash',
      },
      {
        id: 'video',
        label: uiText('models.catalog.tab.video'),
        icon: 'Video',
        description: uiText('models.catalog.tabDesc.video'),
        emptyTitle: uiText('models.catalog.emptyTitle.video'),
        emptyDescription: uiText('models.catalog.emptyDesc.video'),
        placeholder: 'ex.: veo-3.0-generate-preview, grok-imagine-video, gemini-2.5-pro',
      },
      {
        id: 'transcription',
        label: uiText('models.catalog.tab.transcription'),
        icon: 'Mic',
        description: uiText('models.catalog.tabDesc.transcription'),
        emptyTitle: uiText('models.catalog.emptyTitle.transcription'),
        emptyDescription: uiText('models.catalog.emptyDesc.transcription'),
        placeholder: 'ex.: whisper-1, whisper-large-v3',
      },
      {
        id: 'decisions',
        label: uiText('models.catalog.tab.decisions'),
        icon: 'Sparkles',
        description: uiText('models.catalog.tabDesc.decisions'),
        emptyTitle: uiText('models.catalog.emptyTitle.decisions'),
        emptyDescription: uiText('models.catalog.emptyDesc.decisions'),
        placeholder: 'ex.: jev-latest',
      },
      {
        id: 'embeddings',
        label: uiText('models.catalog.tab.embeddings'),
        icon: 'Search',
        description: uiText('models.catalog.tabDesc.embeddings'),
        emptyTitle: uiText('models.catalog.emptyTitle.embeddings'),
        emptyDescription: uiText('models.catalog.emptyDesc.embeddings'),
        placeholder: 'ex.: nomic-embed-text, text-embedding-3-small',
      },
    ],
    [],
  );

  const availableProviders = providers.data ?? [];
  const selectableProviders = useMemo(
    () =>
      availableProviders
        .filter((provider) => !['custom-models', 'lilka-free', 'openai-account', 'github-copilot-account'].includes(provider.name))
        .sort((left, right) => providerDisplayName(left.name).localeCompare(providerDisplayName(right.name), undefined, { sensitivity: 'base' })),
    [availableProviders],
  );

  const catalogModels = useMemo(() => {
    const rawModels = (models.data ?? []) as unknown as ModelListItem[];
    return rawModels.filter(
      (model) =>
        model.provider?.name !== 'lilka-free' &&
        model.provider?.name !== 'custom-models' &&
        !(model as ModelListItem & { executionSequence?: unknown[] }).executionSequence?.length,
    );
  }, [models.data]);

  const countsByCategory = useMemo(() => {
    const counts: Record<ModelCatalogCategory, number> = {
      text: 0,
      image: 0,
      audio: 0,
      video: 0,
      transcription: 0,
      decisions: 0,
      embeddings: 0,
    };
    for (const model of catalogModels) {
      for (const category of Object.keys(counts) as ModelCatalogCategory[]) {
        if (modelMatchesCatalogCategory(model, category, 'all')) {
          counts[category] += 1;
        }
      }
    }
    return counts;
  }, [catalogModels]);

  const activeCategory: ModelCatalogCategory = activeTab === 'defaults' ? 'text' : activeTab;
  const activeCategoryMeta = categories.find((cat) => cat.id === activeCategory) ?? categories[0];
  const isMediaTab = activeTab !== 'defaults' && MEDIA_CATEGORIES.has(activeCategory);

  const directionCounts = useMemo(() => {
    if (!isMediaTab) return { all: 0, input: 0, generation: 0 };
    return {
      all: catalogModels.filter((m) => modelMatchesCatalogCategory(m, activeCategory, 'all')).length,
      input: catalogModels.filter((m) => modelMatchesCatalogCategory(m, activeCategory, 'input')).length,
      generation: catalogModels.filter((m) => modelMatchesCatalogCategory(m, activeCategory, 'generation')).length,
    };
  }, [activeCategory, catalogModels, isMediaTab]);

  const configuredDefaultsCount = useMemo(() => {
    const defaults = userSettings.data?.defaultCapabilityModels;
    let count = 0;
    for (const slot of CAPABILITY_MODEL_SLOTS) {
      if (defaults?.[slot]?.modelId) count += 1;
    }
    return count;
  }, [userSettings.data?.defaultCapabilityModels]);

  const categoryModels = useMemo(() => {
    if (activeTab === 'defaults') return [];
    const effectiveDirection = MEDIA_CATEGORIES.has(activeCategory) ? mediaDirection : 'all';
    return catalogModels.filter((model) => modelMatchesCatalogCategory(model, activeCategory, effectiveDirection));
  }, [activeCategory, activeTab, catalogModels, mediaDirection]);

  const pipelineTaskFacets = useMemo(() => {
    const counts = new Map<ModelPipelineTask, number>();
    for (const model of categoryModels) {
      for (const task of resolveModelPipelineTasks(model)) {
        counts.set(task, (counts.get(task) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]));
  }, [categoryModels]);

  const hasModelQueryError = models.isError || providers.isError;
  const modelGroups = useMemo<ModelGroup[]>(() => {
    if (activeTab === 'defaults') return [];
    const providerOrder = new Map(availableProviders.map((provider, index) => [provider.id, index]));
    const fallbackProviderOrder = Number.MAX_SAFE_INTEGER;
    const sortedModels = categoryModels
      .filter((model) => activePipelineTask === 'all' || modelMatchesPipelineTask(model, activePipelineTask))
      .map((model, index) => ({ index, model }))
      .sort((left, right) => {
        const leftProviderOrder = providerOrder.get(left.model.provider?.id ?? '') ?? fallbackProviderOrder;
        const rightProviderOrder = providerOrder.get(right.model.provider?.id ?? '') ?? fallbackProviderOrder;
        if (leftProviderOrder !== rightProviderOrder) return leftProviderOrder - rightProviderOrder;

        const providerNameComparison = providerDisplayName(left.model.provider?.name).localeCompare(
          providerDisplayName(right.model.provider?.name),
          undefined,
          { sensitivity: 'base' },
        );
        if (providerNameComparison !== 0) return providerNameComparison;

        const modelNameComparison = left.model.name.localeCompare(right.model.name, undefined, { sensitivity: 'base' });
        if (modelNameComparison !== 0) return modelNameComparison;

        return left.index - right.index;
      });

    return sortedModels.reduce<ModelGroup[]>((groups, { model }) => {
      const key = model.provider?.id ?? '__missing-provider';
      const providerName = providerDisplayName(model.provider?.name);
      const currentGroup = groups.at(-1);

      if (currentGroup?.key === key) {
        currentGroup.models.push(model);
        return groups;
      }

      groups.push({ key, providerName, models: [model] });
      return groups;
    }, []);
  }, [activePipelineTask, activeTab, availableProviders, categoryModels]);

  const normalizedModelSearch = modelSearch.trim().toLowerCase();
  const visibleModelGroups = useMemo<ModelGroup[]>(() => {
    if (!normalizedModelSearch) return modelGroups;
    return modelGroups
      .map((group) => ({
        ...group,
        models: group.models.filter((item) => {
          const haystack = `${item.name} ${group.providerName} ${modelSearchableCapabilitiesText(item)}`.toLowerCase();
          return haystack.includes(normalizedModelSearch);
        }),
      }))
      .filter((group) => group.models.length > 0);
  }, [modelGroups, normalizedModelSearch]);

  const selectedModel = catalogModels.find((model) => model.id === editingModelId) ?? null;
  const selectModelForEdit = (id: string) => {
    const model = catalogModels.find((candidate) => candidate.id === id);
    if (!model) {
      setEditingModelId(null);
      return;
    }
    setEditingModelId(id);
    setEditName(model.name);
    setEditKind(model.interactionKind ?? 'generative');
    setEditInputs(normalizeModalityList(model.inputModalities));
    setEditOutputs(normalizeModalityList(model.outputModalities));
    setEditPipelineTag(model.pipelineTag ?? '');
    setEditError(null);
    setDefaultQuickNotice(null);
    updateModel.reset();
    setPricingDraft({
      input: model.pricePerMTokensIn?.toString() ?? '',
      output: model.pricePerMTokensOut?.toString() ?? '',
      cachedInput: model.pricePerMTokensCachedIn?.toString() ?? '',
    });
  };

  const openAddForm = () => {
    const preset = defaultModalitiesForTab(activeCategory);
    setNewModelKind(preset.kind);
    setNewInputs(preset.inputs);
    setNewOutputs(preset.outputs);
    setNewPipelineTag('');
    setNewModelName('');
    setNewModelError(null);
    createModel.reset();
    if (!newProviderId && selectableProviders.length > 0) {
      const preferred =
        activeCategory === 'decisions'
          ? selectableProviders.find((p) => p.name === 'typesafe')
          : activeCategory === 'transcription'
            ? selectableProviders.find((p) => p.name === 'whisper-local' || p.name === 'openai')
            : activeCategory === 'embeddings'
              ? selectableProviders.find((p) => p.name === 'ollama' || p.name === 'openai')
              : activeCategory === 'video'
                ? selectableProviders.find((p) => p.name === 'google' || p.name === 'replicate' || p.name === 'grok')
                : selectableProviders[0];
      setNewProviderId(preferred?.id ?? selectableProviders[0]?.id ?? '');
    }
    setShowAddForm((prev) => !prev);
  };

  const applyNewKindPreset = (kind: ModelInteractionKind) => {
    setNewModelKind(kind);
    setNewPipelineTag('');
    const preset = KIND_PRESETS.find((item) => item.kind === kind);
    if (preset) {
      setNewInputs([...preset.defaultInputs]);
      setNewOutputs([...preset.defaultOutputs]);
    }
  };

  const applyNewTaskPreset = (taskValue: string) => {
    setNewPipelineTag(taskValue);
    const preset = MODEL_PIPELINE_TASK_PRESETS.find((item) => item.task === taskValue);
    if (preset) {
      setNewModelKind(preset.interactionKind);
      setNewInputs([...preset.inputModalities]);
      setNewOutputs([...preset.outputModalities]);
    }
  };

  const applyEditTaskPreset = (taskValue: string) => {
    setEditPipelineTag(taskValue);
    const preset = MODEL_PIPELINE_TASK_PRESETS.find((item) => item.task === taskValue);
    if (preset) {
      setEditKind(preset.interactionKind);
      setEditInputs([...preset.inputModalities]);
      setEditOutputs([...preset.outputModalities]);
    }
  };

  const submitNewModel = async () => {
    if (!newProviderId) {
      setNewModelError(uiText('models.catalog.selectProviderError'));
      return;
    }
    if (!newModelName.trim()) {
      setNewModelError(uiText('console.the.model.name.cannot.be.empty.3a87a7'));
      return;
    }
    setNewModelError(null);
    const derivedKind = inferInteractionKindFromModalities(newInputs, newOutputs, newModelKind);
    try {
      await createModel.mutateAsync({
        providerId: newProviderId,
        name: newModelName.trim(),
        interactionKind: derivedKind,
        inputModalities: newInputs,
        outputModalities: newOutputs,
        pipelineTag: newPipelineTag || null,
        capabilitiesManualOverride: true,
      });
    } catch {
      // Mutation error is rendered inline.
    }
  };

  const parsePrice = (value: string) => (value.trim() === '' ? null : Number(value));
  const pricingValues = [pricingDraft.input, pricingDraft.output, pricingDraft.cachedInput].map(parsePrice);
  const pricingValid = pricingValues.every((value) => value == null || (Number.isFinite(value) && value >= 0));

  const saveModelEdit = async () => {
    if (!selectedModel || !pricingValid) return;
    if (!editName.trim()) {
      setEditError(uiText('console.the.model.name.cannot.be.empty.3a87a7'));
      return;
    }
    setEditError(null);
    const derivedKind = inferInteractionKindFromModalities(editInputs, editOutputs, editKind);
    try {
      await updateModel.mutateAsync({
        id: selectedModel.id,
        name: editName.trim(),
        interactionKind: derivedKind,
        inputModalities: editInputs,
        outputModalities: editOutputs,
        pipelineTag: editPipelineTag || null,
        capabilitiesManualOverride: true,
        ...(selectedModel.provider?.billingMode === 'metered'
          ? {
              pricePerMTokensIn: pricingValues[0],
              pricePerMTokensOut: pricingValues[1],
              pricePerMTokensCachedIn: pricingValues[2],
            }
          : {}),
      });
      setEditingModelId(null);
      void utils.agentRouter.queryAgents.invalidate();
    } catch {
      /* Mutation state keeps the editor open with a retryable error. */
    }
  };

  const resetAutoCapabilities = async () => {
    if (!selectedModel) return;
    try {
      const updated = await updateModel.mutateAsync({
        id: selectedModel.id,
        capabilitiesManualOverride: false,
      });
      if (updated) {
        const hydrated = updated as unknown as ModelListItem;
        setEditKind(hydrated.interactionKind ?? 'generative');
        setEditInputs(normalizeModalityList(hydrated.inputModalities));
        setEditOutputs(normalizeModalityList(hydrated.outputModalities));
        setEditPipelineTag(hydrated.pipelineTag ?? '');
      }
    } catch {
      // Mutation error is rendered inline.
    }
  };

  const assignQuickDefault = async (slot: CapabilityModelSlot) => {
    if (!selectedModel || !userSettings.data) return;
    setDefaultQuickNotice(null);
    try {
      await updateUserSettings.mutateAsync({
        id: userSettings.data.id,
        defaultCapabilityModels: {
          [slot]: { modelId: selectedModel.id, credentialId: null },
        },
      });
      setDefaultQuickNotice(uiText('models.defaults.quickAssigned', { value0: uiText(`models.defaults.slot.${slot}` as never) }));
    } catch {
      // Mutation error rendered inline.
    }
  };

  const eligibleQuickSlots = useMemo(() => {
    if (!selectedModel) return [];
    const candidate = {
      name: editName,
      interactionKind: inferInteractionKindFromModalities(editInputs, editOutputs, editKind),
      inputModalities: editInputs,
      outputModalities: editOutputs,
      pipelineTag: editPipelineTag || null,
    };
    return CAPABILITY_MODEL_SLOTS.filter((slot) => modelHasCapability(candidate, SLOT_REQUIRED_CAPABILITY[slot]));
  }, [editInputs, editKind, editName, editOutputs, editPipelineTag, selectedModel]);

  return (
    <div className={styles.root}>
      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title={uiText('console.delete.model.fb0d01')}
        message={pendingDelete ? uiText('console.delete.from.this.local.catalog.references.from.agents.daadbf', { value0: pendingDelete.name }) : ''}
        confirmLabel={uiText('console.delete.model.fb0d01')}
        cancelLabel={uiText('components.cancel.c111e0')}
        variant="danger"
        isPending={deleteModel.isPending}
        errorMessage={deleteModel.error?.message ?? null}
        onConfirm={() => pendingDelete && deleteModel.mutate({ id: pendingDelete.id })}
        onCancel={() => {
          if (!deleteModel.isPending) setPendingDelete(null);
        }}
      />

      <div className={styles.topBar}>
        <div className={styles.categoryTabs} role="tablist" aria-label={uiText('models.catalog.categoriesAria')}>
          {categories.map((category) => {
            const active = activeTab === category.id;
            return (
              <button
                key={category.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={active ? `${styles.categoryTab} ${styles.categoryTabActive}` : styles.categoryTab}
                onClick={() => {
                  setActiveTab(category.id);
                  setMediaDirection('all');
                  setActivePipelineTask('all');
                  setEditingModelId(null);
                }}
              >
                <Icon name={category.icon} size="sm" />
                <span>{category.label}</span>
                <span className={styles.categoryCount}>{countsByCategory[category.id]}</span>
              </button>
            );
          })}
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'defaults'}
            className={activeTab === 'defaults' ? `${styles.categoryTab} ${styles.categoryTabActive}` : styles.categoryTab}
            onClick={() => {
              setActiveTab('defaults');
              setEditingModelId(null);
            }}
          >
            <Icon name="Sliders" size="sm" />
            <span>{uiText('models.catalog.tab.defaults')}</span>
            <span className={styles.categoryCount}>{configuredDefaultsCount}</span>
          </button>
        </div>

        <div className={styles.topActions}>
          <Button variant="ghost" size="sm" onClick={() => navigate(projectsHubPath('console', 'providers'))} leftIcon={<Icon name="Sliders" size="sm" />}>
            {uiText('models.catalog.manageProviders')}
          </Button>
          <Button variant="default" size="sm" onClick={() => syncAll.mutate()} disabled={syncAll.isPending} leftIcon={<Icon name="Refresh" size="sm" />}>
            {syncAll.isPending ? uiText('components.syncing.b2c304') : uiText('components.sync.e32f49')}
          </Button>
          <Button variant="primary" size="sm" onClick={openAddForm} leftIcon={<Icon name="Plus" size="sm" />}>
            {uiText('models.catalog.addModel')}
          </Button>
        </div>
      </div>

      {activeTab === 'defaults' ? (
        <DefaultCapabilityModelsPanel catalogModels={catalogModels} />
      ) : (
        <>
          <div className={styles.categoryMetaRow}>
            <span className={styles.categoryHint}>{activeCategoryMeta.description}</span>
            {lastSyncAt ? (
              <span className={styles.syncMeta}>
                {formatLastSyncLabel(lastSyncAt)}
                {lastSyncSynced != null ? ` · ${formatSyncSummary(lastSyncSynced, lastSyncFailedCount ?? 0)}` : null}
              </span>
            ) : null}
          </div>

          {isMediaTab ? (
            <div className={styles.directionBar}>
              <fieldset className={styles.directionPills} aria-label={uiText('models.catalog.mediaDirectionAria')}>
                {(
                  [
                    ['all', uiText('models.catalog.direction.all'), directionCounts.all],
                    ['input', uiText('models.catalog.direction.input'), directionCounts.input],
                    ['generation', uiText('models.catalog.direction.generation'), directionCounts.generation],
                  ] as const
                ).map(([dir, label, count]) => (
                  <button
                    key={dir}
                    type="button"
                    aria-pressed={mediaDirection === dir}
                    className={mediaDirection === dir ? `${styles.directionPill} ${styles.directionPillActive}` : styles.directionPill}
                    onClick={() => {
                      setMediaDirection(dir);
                      setActivePipelineTask('all');
                    }}
                  >
                    <span>{label}</span>
                    <span className={styles.categoryCount}>{count}</span>
                  </button>
                ))}
              </fieldset>
              <Button variant="ghost" size="sm" onClick={() => setActiveTab('defaults')} leftIcon={<Icon name="Sliders" size="sm" />}>
                {uiText('models.catalog.configureDefaultsAction')}
              </Button>
            </div>
          ) : null}

          {pipelineTaskFacets.length > 1 ? (
            <div className={styles.taskFilterBar} role="group" aria-label={uiText('models.tasks.filterAria')}>
              <button
                type="button"
                aria-pressed={activePipelineTask === 'all'}
                className={activePipelineTask === 'all' ? `${styles.taskFilterPill} ${styles.taskFilterPillActive}` : styles.taskFilterPill}
                onClick={() => setActivePipelineTask('all')}
              >
                <span>{uiText('models.tasks.filterAll')}</span>
                <span className={styles.categoryCount}>{categoryModels.length}</span>
              </button>
              {pipelineTaskFacets.map(([task, count]) => (
                <button
                  key={task}
                  type="button"
                  aria-pressed={activePipelineTask === task}
                  title={pipelineTaskDescription(task)}
                  className={
                    activePipelineTask === task ? `${styles.taskFilterPill} ${styles.taskFilterPillActive} lk-mono` : `${styles.taskFilterPill} lk-mono`
                  }
                  onClick={() => setActivePipelineTask(task)}
                >
                  <span>{task}</span>
                  <span className={styles.categoryCount}>{count}</span>
                </button>
              ))}
            </div>
          ) : null}

          {showAddForm ? (
            <div className={styles.addModelGrid}>
              <Text as="div" size={12} weight={600} className={styles.fullRow}>
                {uiText('models.catalog.addDialogTitle')}
              </Text>
              <label className={styles.fieldLabel}>
                <span className={styles.fieldLabelText}>{uiText('models.catalog.providerLabel')}</span>
                <select
                  aria-label={uiText('models.catalog.newModelProviderAria')}
                  className={INPUT_CLASS}
                  value={newProviderId}
                  disabled={createModel.isPending}
                  onChange={(event) => setNewProviderId(event.target.value)}
                >
                  <option value="">{uiText('models.catalog.selectProviderPlaceholder')}</option>
                  {selectableProviders.map((provider) => (
                    <option key={provider.id} value={provider.id}>
                      {providerDisplayName(provider.name)}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.fieldLabel}>
                <span className={styles.fieldLabelText}>{uiText('models.catalog.categoryLabel')}</span>
                <select
                  aria-label={uiText('models.catalog.newModelCategoryAria')}
                  className={INPUT_CLASS}
                  value={newModelKind}
                  disabled={createModel.isPending}
                  onChange={(event) => applyNewKindPreset(event.target.value as ModelInteractionKind)}
                >
                  {KIND_PRESETS.map((preset) => (
                    <option key={preset.kind} value={preset.kind}>
                      {uiText(preset.labelKey as never)}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.fieldLabel}>
                <span className={styles.fieldLabelText}>{uiText('models.tasks.presetLabel')}</span>
                <select
                  aria-label={uiText('models.tasks.presetLabel')}
                  className={INPUT_CLASS}
                  value={newPipelineTag}
                  disabled={createModel.isPending}
                  onChange={(event) => applyNewTaskPreset(event.target.value)}
                >
                  <option value="">{uiText('models.tasks.presetPlaceholder')}</option>
                  {MODEL_PIPELINE_TASK_PRESETS.map((preset) => (
                    <option key={preset.task} value={preset.task}>
                      {preset.task}
                    </option>
                  ))}
                </select>
              </label>
              <label className={`${styles.fieldLabel} ${styles.fullRow}`}>
                <span className={styles.fieldLabelText}>{uiText('console.model.name.077fcb')}</span>
                <input
                  aria-label={uiText('console.model.name.077fcb')}
                  className={INPUT_CLASS}
                  value={newModelName}
                  placeholder={activeCategoryMeta.placeholder}
                  disabled={createModel.isPending}
                  onChange={(event) => setNewModelName(event.target.value)}
                />
              </label>
              <label className={styles.fieldLabel}>
                <span className={styles.fieldLabelText}>{uiText('models.tasks.presetLabel')}</span>
                <select
                  aria-label={uiText('models.tasks.presetLabel')}
                  className={INPUT_CLASS}
                  value={editPipelineTag}
                  disabled={updateModel.isPending}
                  onChange={(event) => applyEditTaskPreset(event.target.value)}
                >
                  <option value="">{uiText('models.tasks.presetPlaceholder')}</option>
                  {MODEL_PIPELINE_TASK_PRESETS.map((preset) => (
                    <option key={preset.task} value={preset.task}>
                      {preset.task}
                    </option>
                  ))}
                </select>
              </label>

              <div className={`${styles.modalityGroup} ${styles.fullRow}`}>
                <span className={styles.fieldLabelText}>{uiText('models.capabilities.inputsLabel')}</span>
                <div className={styles.modalityChecks}>
                  {INPUT_MODALITY_OPTIONS.map((option) => {
                    const checked = hasModalitySelected(newInputs, option.value);
                    return (
                      <label key={option.value} className={checked ? `${styles.modalityToggle} ${styles.modalityToggleActive}` : styles.modalityToggle}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={createModel.isPending}
                          onChange={() => setNewInputs((prev) => toggleModality(prev, option.value))}
                        />
                        <span>{uiText(option.labelKey as never)}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className={`${styles.modalityGroup} ${styles.fullRow}`}>
                <span className={styles.fieldLabelText}>{uiText('models.capabilities.outputsLabel')}</span>
                <div className={styles.modalityChecks}>
                  {OUTPUT_MODALITY_OPTIONS.map((option) => {
                    const checked = hasModalitySelected(newOutputs, option.value);
                    return (
                      <label key={option.value} className={checked ? `${styles.modalityToggle} ${styles.modalityToggleActive}` : styles.modalityToggle}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={createModel.isPending}
                          onChange={() => setNewOutputs((prev) => toggleModality(prev, option.value))}
                        />
                        <span>{uiText(option.labelKey as never)}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className={`${styles.modalityGroup} ${styles.fullRow}`}>
                <span className={styles.fieldLabelText}>{uiText('models.tasks.derivedPreview')}</span>
                <Inline gap={6} wrap>
                  {listDisplayPipelineTasks({
                    name: newModelName,
                    interactionKind: inferInteractionKindFromModalities(newInputs, newOutputs, newModelKind),
                    inputModalities: newInputs,
                    outputModalities: newOutputs,
                    pipelineTag: newPipelineTag || null,
                  }).map((task) => (
                    <Chip key={task} tone={pipelineTaskTone(task)} className="lk-mono" title={pipelineTaskDescription(task)}>
                      {task}
                    </Chip>
                  ))}
                </Inline>
              </div>
              <Inline gap={8} className={styles.fullRow}>
                <Button variant="primary" size="sm" disabled={createModel.isPending} onClick={() => void submitNewModel()}>
                  {createModel.isPending ? uiText('models.catalog.adding') : uiText('models.catalog.saveToCatalog')}
                </Button>
                <Button variant="ghost" size="sm" disabled={createModel.isPending} onClick={() => setShowAddForm(false)}>
                  {uiText('components.cancel.c111e0')}
                </Button>
              </Inline>
              {newModelError ? (
                <div className={styles.fullRow}>
                  <InlineStatus tone="error">{newModelError}</InlineStatus>
                </div>
              ) : null}
              {createModel.isError ? (
                <div className={styles.fullRow}>
                  <InlineStatus tone="error">{createModel.error.message}</InlineStatus>
                </div>
              ) : null}
            </div>
          ) : null}

          {hasModelQueryError ? (
            <InlineStatus tone="error" compact>
              {uiText('console.could.not.load.models.or.providers.refresh.the.console.5d3eb7')}
            </InlineStatus>
          ) : null}
          {syncAll.isError ? (
            <InlineStatus tone="error" compact>
              {uiText('console.could.not.sync.models.562a74')} {syncAll.error?.message ?? uiText('components.try.again.after.reviewing.the.provider.651205')}
            </InlineStatus>
          ) : syncAll.isSuccess ? (
            <InlineStatus tone="success" compact>
              {uiText('console.sync.complete.497a61')}{' '}
              {lastSyncSynced != null ? formatSyncSummary(lastSyncSynced, lastSyncFailedCount ?? 0) : uiText('components.the.model.list.was.updated.eb4ead')}
            </InlineStatus>
          ) : null}

          {activeCategory === 'text' ? (
            <>
              <CustomModelsSettings />
              <LilkaFreeWizard />
            </>
          ) : null}

          <div className={styles.catalogToolbar}>
            <input
              type="search"
              value={modelSearch}
              onChange={(event) => setModelSearch(event.target.value)}
              placeholder={uiText('console.search.models.6297a8')}
              aria-label={uiText('console.search.models.6297a8')}
              className={styles.catalogSearchInput}
            />
          </div>

          {models.isLoading || providers.isLoading ? (
            <InlineStatus compact>{uiText('components.loading.bca482')}</InlineStatus>
          ) : visibleModelGroups.length === 0 ? (
            <div className={styles.tableWrap}>
              <InlineStatus compact>{activeCategoryMeta.emptyTitle}</InlineStatus>
            </div>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.modelTable} aria-label={`${uiText('models.catalog.gridAriaPrefix')} ${activeCategoryMeta.label}`}>
                <thead>
                  <tr>
                    <th scope="col">Model</th>
                    <th scope="col">Capabilities</th>
                    <th scope="col">Context</th>
                    <th scope="col">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleModelGroups.flatMap((group) => [
                    <tr key={`group:${group.key}`} className={styles.modelGroupRow}>
                      <td colSpan={4}>{`${group.providerName} (${group.models.length})`}</td>
                    </tr>,
                    ...group.models.map((item) => {
                      const metadataStatus = modelMetadataStatus(item);
                      const metadata = modelMetadataBadge(metadataStatus);
                      const contextLabel = modelHasCapability(item, 'text_generation') ? formatContextWindow(item.contextWindow) : null;
                      const taskChips = modelPipelineTaskChips(item);
                      const capsText = taskChips.length > 0 ? taskChips.map((chip) => chip.label).join(' · ') : modelSearchableCapabilitiesText(item) || '—';
                      const isSelected = editingModelId === item.id;
                      const sourceLabel = item.capabilitiesManualOverride
                        ? uiText('models.capabilities.manualBadge')
                        : isSubscriptionModel(item)
                          ? uiText('components.oauth.subscription.badge.d4e5f6')
                          : metadata.label;
                      const isSynced = !item.capabilitiesManualOverride && metadata.tone === 'ok';

                      return (
                        <tr
                          key={item.id}
                          className={isSelected ? `${styles.modelRow} ${styles.modelRowSelected}` : styles.modelRow}
                          onClick={() => selectModelForEdit(item.id)}
                        >
                          <td>
                            <button
                              type="button"
                              aria-label={item.name}
                              className={styles.modelNameButton}
                              onClick={(event) => {
                                event.stopPropagation();
                                selectModelForEdit(item.id);
                              }}
                            >
                              {item.name}
                            </button>
                          </td>
                          <td className={styles.modelCaps}>{capsText}</td>
                          <td className={styles.modelContext}>{contextLabel ?? '—'}</td>
                          <td>
                            <span className={styles.modelSource}>
                              {isSynced ? <span className={styles.modelSourceDot} aria-hidden="true" /> : null}
                              <span>{sourceLabel}</span>
                            </span>
                          </td>
                        </tr>
                      );
                    }),
                  ])}
                </tbody>
              </table>
            </div>
          )}

          {selectedModel ? (
            <div className={styles.addModelGrid}>
              <Inline align="center" justify="between" gap={8} wrap className={styles.fullRow}>
                <Text as="div" size={12} weight={600}>
                  {uiText('console.edit.model.f12ef3')} {selectedModel.name}
                </Text>
                <Inline gap={6} align="center">
                  {selectedModel.capabilitiesManualOverride ? (
                    <>
                      <Chip tone="info">{uiText('models.capabilities.manualBadge')}</Chip>
                      <Button variant="ghost" size="sm" disabled={updateModel.isPending} onClick={() => void resetAutoCapabilities()}>
                        {uiText('models.capabilities.restoreAuto')}
                      </Button>
                    </>
                  ) : (
                    <Chip>{uiText('models.capabilities.autoDetectedBadge')}</Chip>
                  )}
                </Inline>
              </Inline>

              <label className={styles.fieldLabel}>
                <span className={styles.fieldLabelText}>{uiText('console.model.name.077fcb')}</span>
                <input
                  className={INPUT_CLASS}
                  value={editName}
                  onChange={(event) => setEditName(event.target.value)}
                  aria-required="true"
                  aria-invalid={Boolean(editError)}
                />
                <span className={styles.fieldLabelText}>{uiText('console.name.sent.to.the.provider.on.future.runs.id.511995')}</span>
              </label>
              <label className={styles.fieldLabel}>
                <span className={styles.fieldLabelText}>{uiText('models.catalog.categoryLabel')}</span>
                <select
                  aria-label={uiText('models.catalog.modelCategoryAria')}
                  className={INPUT_CLASS}
                  value={editKind}
                  onChange={(event) => {
                    const nextKind = event.target.value as ModelInteractionKind;
                    setEditKind(nextKind);
                    const preset = KIND_PRESETS.find((item) => item.kind === nextKind);
                    if (preset) {
                      setEditInputs([...preset.defaultInputs]);
                      setEditOutputs([...preset.defaultOutputs]);
                    }
                  }}
                >
                  {KIND_PRESETS.map((preset) => (
                    <option key={preset.kind} value={preset.kind}>
                      {uiText(preset.labelKey as never)}
                    </option>
                  ))}
                </select>
                <span className={styles.fieldLabelText}>{uiText('models.catalog.categoryHelp')}</span>
              </label>

              <label className={styles.fieldLabel}>
                <span className={styles.fieldLabelText}>{uiText('models.tasks.presetLabel')}</span>
                <select
                  aria-label={uiText('models.tasks.presetLabel')}
                  className={INPUT_CLASS}
                  value={editPipelineTag}
                  disabled={updateModel.isPending}
                  onChange={(event) => applyEditTaskPreset(event.target.value)}
                >
                  <option value="">{uiText('models.tasks.presetPlaceholder')}</option>
                  {MODEL_PIPELINE_TASK_PRESETS.map((preset) => (
                    <option key={preset.task} value={preset.task}>
                      {preset.task}
                    </option>
                  ))}
                </select>
              </label>

              <div className={`${styles.modalityGroup} ${styles.fullRow}`}>
                <span className={styles.fieldLabelText}>{uiText('models.capabilities.inputsLabel')}</span>
                <div className={styles.modalityChecks}>
                  {INPUT_MODALITY_OPTIONS.map((option) => {
                    const checked = hasModalitySelected(editInputs, option.value);
                    return (
                      <label key={option.value} className={checked ? `${styles.modalityToggle} ${styles.modalityToggleActive}` : styles.modalityToggle}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={updateModel.isPending}
                          onChange={() => setEditInputs((prev) => toggleModality(prev, option.value))}
                        />
                        <span>{uiText(option.labelKey as never)}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className={`${styles.modalityGroup} ${styles.fullRow}`}>
                <span className={styles.fieldLabelText}>{uiText('models.capabilities.outputsLabel')}</span>
                <div className={styles.modalityChecks}>
                  {OUTPUT_MODALITY_OPTIONS.map((option) => {
                    const checked = hasModalitySelected(editOutputs, option.value);
                    return (
                      <label key={option.value} className={checked ? `${styles.modalityToggle} ${styles.modalityToggleActive}` : styles.modalityToggle}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={updateModel.isPending}
                          onChange={() => setEditOutputs((prev) => toggleModality(prev, option.value))}
                        />
                        <span>{uiText(option.labelKey as never)}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className={`${styles.modalityGroup} ${styles.fullRow}`}>
                <span className={styles.fieldLabelText}>{uiText('models.tasks.derivedPreview')}</span>
                <Inline gap={6} wrap>
                  {listDisplayPipelineTasks({
                    name: editName,
                    interactionKind: inferInteractionKindFromModalities(editInputs, editOutputs, editKind),
                    inputModalities: editInputs,
                    outputModalities: editOutputs,
                    pipelineTag: editPipelineTag || null,
                  }).map((task) => (
                    <Chip key={task} tone={pipelineTaskTone(task)} className="lk-mono" title={pipelineTaskDescription(task)}>
                      {task}
                    </Chip>
                  ))}
                </Inline>
              </div>

              {eligibleQuickSlots.length > 0 && userSettings.data ? (
                <div className={`${styles.modalityGroup} ${styles.fullRow}`}>
                  <span className={styles.fieldLabelText}>{uiText('models.defaults.quickAssignLabel')}</span>
                  <Inline gap={6} wrap>
                    {eligibleQuickSlots.map((slot) => {
                      const isCurrentDefault = userSettings.data?.defaultCapabilityModels?.[slot]?.modelId === selectedModel.id;
                      return (
                        <Button
                          key={slot}
                          type="button"
                          size="sm"
                          variant={isCurrentDefault ? 'primary' : 'ghost'}
                          disabled={updateUserSettings.isPending || isCurrentDefault}
                          onClick={() => void assignQuickDefault(slot)}
                        >
                          {isCurrentDefault ? `✓ ${uiText(`models.defaults.slot.${slot}` as never)}` : uiText(`models.defaults.slot.${slot}` as never)}
                        </Button>
                      );
                    })}
                  </Inline>
                </div>
              ) : null}

              {selectedModel.provider?.billingMode === 'metered' ? (
                <div className={styles.fullRow}>{uiText('console.price.per.million.tokens.123728')}</div>
              ) : null}
              {selectedModel.provider?.billingMode === 'metered'
                ? (
                    [
                      [uiText('components.input.73f831'), 'input'],
                      [uiText('components.output.70db5e'), 'output'],
                      [uiText('console.cached.input.1ca218'), 'cachedInput'],
                    ] as const
                  ).map(([label, field]) => (
                    <label key={field} className={styles.fieldLabel}>
                      <span className={styles.fieldLabelText}>{label}</span>
                      <input
                        className={INPUT_CLASS}
                        type="number"
                        min="0"
                        step="any"
                        value={pricingDraft[field]}
                        onChange={(event) =>
                          setPricingDraft((current) => ({
                            ...current,
                            [field]: event.target.value,
                          }))
                        }
                        placeholder={uiText('console.unknown.11ab62')}
                      />
                    </label>
                  ))
                : null}
              <Inline gap={8} className={styles.fullRow}>
                <Button variant="primary" size="sm" disabled={!pricingValid || updateModel.isPending} onClick={() => void saveModelEdit()}>
                  {updateModel.isPending ? uiText('console.saving.model.38427c') : uiText('console.save.model.0f5f23')}
                </Button>
                <Button variant="ghost" size="sm" disabled={updateModel.isPending || deleteModel.isPending} onClick={() => setEditingModelId(null)}>
                  {uiText('console.cancel.editing.f62a5f')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={updateModel.isPending || deleteModel.isPending}
                  onClick={() => {
                    deleteModel.reset();
                    setPendingDelete(selectedModel);
                  }}
                >
                  {uiText('console.delete.model.fb0d01')}
                </Button>
              </Inline>
              {defaultQuickNotice ? (
                <div className={styles.fullRow}>
                  <InlineStatus tone="success" compact>
                    {defaultQuickNotice}
                  </InlineStatus>
                </div>
              ) : null}
              {updateUserSettings.isError ? (
                <div className={styles.fullRow}>
                  <InlineStatus tone="error">{updateUserSettings.error.message}</InlineStatus>
                </div>
              ) : null}
              {editError ? (
                <div className={styles.fullRow}>
                  <InlineStatus tone="error">{editError}</InlineStatus>
                </div>
              ) : null}
              {updateModel.isError ? (
                <div className={styles.fullRow}>
                  <InlineStatus tone="error">{updateModel.error.message}</InlineStatus>
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

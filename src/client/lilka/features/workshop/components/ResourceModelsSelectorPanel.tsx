import { useEffect, useMemo, useState } from 'react';
import { useInRouterContext, useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { Inline } from '@/client/lilka/components/ui/layout';
import { formatModelPipelineSummary, type ModelListItem, providerDisplayName } from '@/client/lilka/features/console/modelPresentation';
import { projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { DotAgentsModelsConfig } from '@/shared/dotagents-sdk';
import type { CapabilityModelSlot } from '@/shared/models/capability-defaults.schema';
import { type ModelCapability, modelHasCapability } from '@/shared/models/model-capabilities';
import styles from './ResourceModelsSelectorPanel.module.css';

type ModelSlotKey = keyof DotAgentsModelsConfig;

const BASE_SLOTS: readonly {
  key: ModelSlotKey;
  capability: ModelCapability;
  consoleSlot?: CapabilityModelSlot;
  labelKey: string;
  helperKey?: string;
  disableKey: string;
}[] = [
  {
    key: 'model',
    capability: 'text_generation',
    labelKey: 'hooks.models.primaryLabel',
    disableKey: 'hooks.models.disableSupport',
  },
  {
    key: 'support',
    capability: 'text_generation',
    labelKey: 'hooks.models.supportLabel',
    helperKey: 'tools.models.supportHelper',
    disableKey: 'hooks.models.disableSupport',
  },
  {
    key: 'decisions',
    capability: 'decisions',
    consoleSlot: 'decisions',
    labelKey: 'hooks.models.decisionsLabel',
    disableKey: 'hooks.models.disableDecisions',
  },
  {
    key: 'embeddings',
    capability: 'embeddings',
    consoleSlot: 'embeddings',
    labelKey: 'hooks.models.embeddingsLabel',
    disableKey: 'hooks.models.disableEmbeddings',
  },
];

const MULTIMODAL_SLOTS: readonly {
  key: ModelSlotKey;
  capability: ModelCapability;
  consoleSlot: CapabilityModelSlot;
  labelKey: string;
  disableKey: string;
}[] = [
  {
    key: 'image',
    capability: 'image_generation',
    consoleSlot: 'imageGeneration',
    labelKey: 'tools.models.slot.image',
    disableKey: 'tools.models.disableSlot',
  },
  {
    key: 'vision',
    capability: 'image_input',
    consoleSlot: 'imageInput',
    labelKey: 'tools.models.slot.vision',
    disableKey: 'tools.models.disableSlot',
  },
  {
    key: 'audio',
    capability: 'audio_generation',
    consoleSlot: 'audioGeneration',
    labelKey: 'tools.models.slot.audio',
    disableKey: 'tools.models.disableSlot',
  },
  {
    key: 'audioInput',
    capability: 'audio_input',
    consoleSlot: 'audioInput',
    labelKey: 'tools.models.slot.audioInput',
    disableKey: 'tools.models.disableSlot',
  },
  {
    key: 'transcription',
    capability: 'transcription',
    consoleSlot: 'transcription',
    labelKey: 'tools.models.slot.transcription',
    disableKey: 'tools.models.disableSlot',
  },
  {
    key: 'video',
    capability: 'video_generation',
    consoleSlot: 'videoGeneration',
    labelKey: 'tools.models.slot.video',
    disableKey: 'tools.models.disableSlot',
  },
  {
    key: 'videoInput',
    capability: 'video_input',
    consoleSlot: 'videoInput',
    labelKey: 'tools.models.slot.videoInput',
    disableKey: 'tools.models.disableSlot',
  },
];

const ALL_SLOT_KEYS: readonly ModelSlotKey[] = [...BASE_SLOTS.map((s) => s.key), ...MULTIMODAL_SLOTS.map((s) => s.key)];

type CatalogOption = {
  id: string;
  ref: string;
  label: string;
};

type DraftState = Record<ModelSlotKey, string>;

function cleanModelRef(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return trimmed === 'default' || trimmed === 'inherit' ? '' : trimmed;
}

function normalizeDraft(models?: DotAgentsModelsConfig | null): DraftState {
  const result = {} as DraftState;
  for (const key of ALL_SLOT_KEYS) {
    result[key] = cleanModelRef(models?.[key]);
  }
  return result;
}

function resolveInheritLabel(slotKey: ModelSlotKey, isItemLevel: boolean, defaultFromConsole: string | null): string {
  if (slotKey === 'model') {
    return isItemLevel ? uiText('tools.models.inheritPackOrAgent') : uiText('tools.models.inheritAgent');
  }
  if (isItemLevel) {
    return defaultFromConsole ? uiText('tools.models.inheritPackOrConsoleNamed', { value0: defaultFromConsole }) : uiText('tools.models.inheritPackOrConsole');
  }
  return defaultFromConsole ? uiText('tools.models.inheritConsoleNamed', { value0: defaultFromConsole }) : uiText('tools.models.inheritConsole');
}

function toCatalogOptions(models: ModelListItem[]): CatalogOption[] {
  return models
    .filter((m) => m.provider?.name !== 'custom-models' && m.provider?.name !== 'lilka-free')
    .map((m) => {
      const baseLabel = m.provider?.name ? `${providerDisplayName(m.provider.name)} / ${m.name}` : m.name;
      const taskSummary = formatModelPipelineSummary(m);
      return {
        id: m.id,
        ref: m.provider?.name ? `${m.provider.name}/${m.name}` : m.name,
        label: taskSummary ? `${baseLabel} ${taskSummary}` : baseLabel,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

export interface ResourceModelsSelectorPanelProps {
  resourceKind: 'tool' | 'hook' | 'agent';
  isItemLevel: boolean;
  packSlug: string;
  itemSlug?: string | null;
  currentModels?: DotAgentsModelsConfig | null;
  excludeSlots?: readonly ModelSlotKey[];
  readOnly?: boolean;
  compact?: boolean;
  isSaving?: boolean;
  onSave: (models: DotAgentsModelsConfig) => void;
}

function ViewCatalogButton() {
  const inRouter = useInRouterContext();
  if (!inRouter) return null;
  return <ViewCatalogButtonInner />;
}

function ViewCatalogButtonInner() {
  const navigate = useNavigate();
  return (
    <Button type="button" size="sm" variant="ghost" onClick={() => navigate(projectsHubPath('console', 'models'))}>
      <Icon name="Model" size="sm" /> {uiText('hooks.models.viewCatalog')}
    </Button>
  );
}

export function ResourceModelsSelectorPanel({
  resourceKind,
  isItemLevel,
  packSlug,
  currentModels = null,
  excludeSlots = [],
  readOnly = false,
  compact = false,
  isSaving = false,
  onSave,
}: ResourceModelsSelectorPanelProps) {
  const modelsQuery = trpc.modelRouter.queryModels.useQuery(undefined, { staleTime: 30_000 });
  const settingsQuery = trpc.userSettingsRouter.queryUserSettings.useQuery(undefined, { staleTime: 30_000 });

  const initial = useMemo(() => normalizeDraft(currentModels), [currentModels]);
  const [draft, setDraft] = useState<DraftState>(initial);

  const hasMultimodalSelection = MULTIMODAL_SLOTS.some((slot) => Boolean(initial[slot.key]));
  const isMediaPack = packSlug.startsWith('media-') || packSlug === 'ai';
  const [showMultimodal, setShowMultimodal] = useState<boolean>(hasMultimodalSelection || isMediaPack);

  useEffect(() => {
    setDraft(initial);
  }, [initial]);

  useEffect(() => {
    if (hasMultimodalSelection || isMediaPack) {
      setShowMultimodal(true);
    }
  }, [hasMultimodalSelection, isMediaPack]);

  const rawModels = useMemo(() => (modelsQuery.data ?? []) as unknown as ModelListItem[], [modelsQuery.data]);
  const modelsById = useMemo(() => new Map(rawModels.map((m) => [m.id, m])), [rawModels]);

  const optionsByCapability = useMemo(() => {
    const cache = new Map<ModelCapability, CatalogOption[]>();
    const needed = new Set<ModelCapability>([...BASE_SLOTS.map((s) => s.capability), ...MULTIMODAL_SLOTS.map((s) => s.capability)]);
    for (const cap of needed) {
      cache.set(cap, toCatalogOptions(rawModels.filter((model) => modelHasCapability(model, cap))));
    }
    return cache;
  }, [rawModels]);

  const consoleDefaultLabel = (slot?: CapabilityModelSlot): string | null => {
    if (!slot) return null;
    const binding = settingsQuery.data?.defaultCapabilityModels?.[slot];
    if (!binding?.modelId) return null;
    const found = modelsById.get(binding.modelId);
    if (!found) return null;
    return found.provider?.name ? `${providerDisplayName(found.provider.name)} / ${found.name}` : found.name;
  };

  const excludedSet = useMemo(() => new Set<ModelSlotKey>(excludeSlots), [excludeSlots]);
  const visibleBaseSlots = useMemo(() => BASE_SLOTS.filter((slot) => !excludedSet.has(slot.key)), [excludedSet]);
  const visibleMultimodalSlots = useMemo(() => MULTIMODAL_SLOTS.filter((slot) => !excludedSet.has(slot.key)), [excludedSet]);
  const visibleSlotKeys = useMemo(
    () => [...visibleBaseSlots.map((slot) => slot.key), ...visibleMultimodalSlots.map((slot) => slot.key)],
    [visibleBaseSlots, visibleMultimodalSlots],
  );

  const dirty = visibleSlotKeys.some((key) => draft[key] !== initial[key]);
  const hasCustomSelection = visibleSlotKeys.some((key) => Boolean(draft[key]));
  const multimodalCount = visibleMultimodalSlots.filter((slot) => Boolean(draft[slot.key])).length;

  const handleSave = () => {
    const payload: Record<string, string | null> = {};
    for (const key of visibleSlotKeys) {
      payload[key] = draft[key] || null;
    }
    onSave(payload as DotAgentsModelsConfig);
  };

  const renderSlot = (slot: {
    key: ModelSlotKey;
    capability: ModelCapability;
    consoleSlot?: CapabilityModelSlot;
    labelKey: string;
    helperKey?: string;
    disableKey: string;
  }) => {
    const options = optionsByCapability.get(slot.capability) ?? [];
    const value = draft[slot.key];
    const inheritLabel = resolveInheritLabel(slot.key, isItemLevel, consoleDefaultLabel(slot.consoleSlot));
    const helperText = options.length === 0 ? uiText('tools.models.emptyCatalogForSlot') : slot.helperKey ? uiText(slot.helperKey as never) : undefined;
    const hasUnknownValue = Boolean(value && value !== 'disabled' && !options.some((m) => m.ref === value));

    return (
      <FormSelect
        key={slot.key}
        label={uiText(slot.labelKey as never)}
        aria-label={uiText(slot.labelKey as never)}
        helperText={helperText}
        value={value}
        disabled={readOnly || isSaving}
        onChange={(event) => setDraft((prev) => ({ ...prev, [slot.key]: event.target.value }))}
      >
        <option value="">{inheritLabel}</option>
        {slot.key !== 'model' ? <option value="disabled">{uiText(slot.disableKey as never)}</option> : null}
        {hasUnknownValue ? <option value={value}>{value}</option> : null}
        {options.map((model) => (
          <option key={model.id} value={model.ref}>
            {model.label}
          </option>
        ))}
      </FormSelect>
    );
  };

  const fields = (
    <>
      <div className={editorialStyles.grid2}>{visibleBaseSlots.map(renderSlot)}</div>

      <div className={styles.mediaToggleRow}>
        <Inline gap={8} align="center">
          <span className={styles.mediaToggleTitle}>{uiText('tools.models.multimodalSectionTitle')}</span>
          {multimodalCount > 0 ? <Chip tone="accent">{multimodalCount}</Chip> : null}
        </Inline>
        <Button type="button" size="sm" variant="ghost" onClick={() => setShowMultimodal((prev) => !prev)}>
          {showMultimodal ? uiText('tools.models.hideMultimodal') : uiText('tools.models.showMultimodal')}
        </Button>
      </div>

      {showMultimodal ? <div className={editorialStyles.grid2}>{visibleMultimodalSlots.map(renderSlot)}</div> : null}

      <Inline gap={8} align="center" wrap>
        {!readOnly ? (
          <Button type="button" size="sm" variant="primary" disabled={!dirty || isSaving} onClick={handleSave}>
            {isSaving ? uiText('tools.models.saving') : uiText('tools.models.save')}
          </Button>
        ) : null}
        <ViewCatalogButton />
      </Inline>
    </>
  );

  if (compact) {
    return (
      <div className={styles.compactBox}>
        <Inline gap={8} align="center" wrap>
          <strong style={{ fontSize: 12 }}>{resourceKind === 'tool' ? uiText('tools.models.overrideTitle') : uiText('hooks.models.overrideTitle')}</strong>
          {hasCustomSelection ? <Chip tone="accent">{uiText('hooks.models.customized')}</Chip> : <Chip>{uiText('hooks.models.inheritingFromPack')}</Chip>}
        </Inline>
        {fields}
      </div>
    );
  }

  return (
    <EditorialPanel
      eyebrow={uiText('tools.models.panelEyebrow')}
      title={resourceKind === 'tool' ? uiText('tools.models.packTitle') : uiText('hooks.models.packTitle')}
      description={resourceKind === 'tool' ? uiText('tools.models.packDescription') : uiText('hooks.models.packDescription')}
      badge={hasCustomSelection ? <Chip tone="accent">{uiText('components.configured.949a53')}</Chip> : <Chip>{uiText('hooks.models.noExplicitModels')}</Chip>}
    >
      {fields}
    </EditorialPanel>
  );
}

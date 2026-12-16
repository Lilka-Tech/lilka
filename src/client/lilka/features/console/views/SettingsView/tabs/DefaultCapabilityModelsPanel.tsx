import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { type ModelListItem, providerDisplayName } from '@/client/lilka/features/console/modelPresentation';
import { personalSettingsPath, projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import {
  CAPABILITY_MODEL_SLOTS,
  type CapabilityModelSlot,
  type DefaultCapabilityModelsMap,
  SLOT_REQUIRED_CAPABILITY,
} from '@/shared/models/capability-defaults.schema';
import { modelHasCapability } from '@/shared/models/model-capabilities';
import styles from './DefaultCapabilityModelsPanel.module.css';

type SlotGroup = {
  id: string;
  title: string;
  description: string;
  slots: readonly {
    slot: CapabilityModelSlot;
    label: string;
    icon: IconName;
    ctxName: string;
    hint: string;
  }[];
};

type SlotDraftEntry = {
  modelId: string;
  credentialId: string;
};

type SlotDraftMap = Record<CapabilityModelSlot, SlotDraftEntry>;

function emptyDraft(): SlotDraftMap {
  return {
    decisions: { modelId: '', credentialId: '' },
    embeddings: { modelId: '', credentialId: '' },
    transcription: { modelId: '', credentialId: '' },
    imageGeneration: { modelId: '', credentialId: '' },
    imageInput: { modelId: '', credentialId: '' },
    audioGeneration: { modelId: '', credentialId: '' },
    audioInput: { modelId: '', credentialId: '' },
    videoGeneration: { modelId: '', credentialId: '' },
    videoInput: { modelId: '', credentialId: '' },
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

export function DefaultCapabilityModelsPanel({ catalogModels }: { catalogModels: readonly ModelListItem[] }) {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const settingsQuery = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const providersQuery = trpc.providerRouter.queryProviders.useQuery(undefined, { staleTime: 30_000 });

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

  const [draft, setDraft] = useState<SlotDraftMap>(persisted);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setDraft(persisted);
  }, [persisted]);

  const providersById = useMemo(() => new Map((providersQuery.data ?? []).map((p) => [p.id, p])), [providersQuery.data]);

  const modelsBySlot = useMemo(() => {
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
  }, [catalogModels]);

  const dirty = CAPABILITY_MODEL_SLOTS.some(
    (slot) => draft[slot].modelId !== persisted[slot].modelId || draft[slot].credentialId !== persisted[slot].credentialId,
  );

  const groups: readonly SlotGroup[] = [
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
      ],
    },
  ];

  const handleSave = () => {
    if (!settingsQuery.data) return;
    setSavedNotice(false);
    const defaultCapabilityModels: DefaultCapabilityModelsMap = {};
    for (const slot of CAPABILITY_MODEL_SLOTS) {
      const entry = draft[slot];
      defaultCapabilityModels[slot] = entry.modelId ? { modelId: entry.modelId, credentialId: entry.credentialId || null } : null;
    }
    updateSettings.mutate({
      id: settingsQuery.data.id,
      defaultCapabilityModels,
    });
  };

  if (settingsQuery.isLoading) {
    return <InlineStatus compact>{uiText('console.loading.preferences.1c0f4e')}</InlineStatus>;
  }

  return (
    <div className={styles.root}>
      {groups.map((group) => (
        <section key={group.id} className={styles.sectionCard}>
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
              const provider = selectedModel?.provider?.id ? providersById.get(selectedModel.provider.id) : null;
              const credentials = (provider?.credentials ?? []).filter((c) => c.configured);
              return (
                <div key={item.slot} className={styles.slotCard}>
                  <div className={styles.slotTop}>
                    <span className={styles.slotTitle}>
                      <Icon name={item.icon} size="sm" />
                      {item.label}
                    </span>
                    <Chip className="lk-mono">{item.ctxName}</Chip>
                  </div>
                  <FormSelect
                    label=""
                    aria-label={item.label}
                    value={current.modelId}
                    disabled={updateSettings.isPending}
                    onChange={(event) => {
                      setSavedNotice(false);
                      setDraft((prev) => ({
                        ...prev,
                        [item.slot]: { modelId: event.target.value, credentialId: '' },
                      }));
                    }}
                  >
                    <option value="">{uiText('models.defaults.unconfiguredOption')}</option>
                    {options.map((model) => (
                      <option key={model.id} value={model.id}>
                        {`${providerDisplayName(model.provider?.name)} / ${model.name}`}
                      </option>
                    ))}
                  </FormSelect>
                  {credentials.length > 0 && selectedModel?.provider?.name !== 'whisper-local' ? (
                    <FormSelect
                      label={uiText('agentRuntime.singleModel.credential')}
                      aria-label={`${item.label} credential`}
                      value={current.credentialId}
                      disabled={updateSettings.isPending}
                      onChange={(event) => {
                        setSavedNotice(false);
                        setDraft((prev) => ({
                          ...prev,
                          [item.slot]: { ...prev[item.slot], credentialId: event.target.value },
                        }));
                      }}
                    >
                      <option value="">{uiText('agentRuntime.singleModel.primaryCredential')}</option>
                      {credentials.map((cred) => (
                        <option key={cred.id} value={cred.id}>
                          {cred.name}
                        </option>
                      ))}
                    </FormSelect>
                  ) : null}
                  <div className={styles.slotHint}>{options.length === 0 ? uiText('models.defaults.noEligibleModels') : item.hint}</div>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      <Inline gap={8} align="center" wrap>
        <Button variant="primary" size="sm" disabled={!dirty || !settingsQuery.data || updateSettings.isPending} onClick={handleSave}>
          {updateSettings.isPending ? uiText('models.defaults.saving') : uiText('models.defaults.save')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => navigate(personalSettingsPath('transcription'))} leftIcon={<Icon name="Mic" size="sm" />}>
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
      {updateSettings.isError ? (
        <InlineStatus tone="error" compact>
          {updateSettings.error.message}
        </InlineStatus>
      ) : null}
    </div>
  );
}

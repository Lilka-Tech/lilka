import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem, type ConsoleCatalogGridSection } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import {
  formatContextWindow,
  formatLastSyncLabel,
  formatSyncSummary,
  isSubscriptionModel,
  type ModelInteractionKind,
  type ModelListItem,
  modelMetadataBadge,
  modelMetadataStatus,
  providerDisplayName,
} from '@/client/lilka/features/console/modelPresentation';
import { LilkaFreeWizard } from '@/client/lilka/features/console/views/AiView/LilkaFreeWizard';
import { projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { CustomModelsSettings } from './CustomModelsSettings';
import styles from './ModelsTab.module.css';

type ModelGroup = {
  key: string;
  providerName: string;
  models: ModelListItem[];
};

const MODEL_CATEGORIES: readonly {
  id: ModelInteractionKind;
  label: string;
  icon: IconName;
  description: string;
  emptyTitle: string;
  emptyDescription: string;
  placeholder: string;
}[] = [
  {
    id: 'generative',
    label: 'Geração',
    icon: 'Model',
    description: 'Modelos de geração de texto e raciocínio disponíveis para agentes, chats, lines e ctx.model / ctx.supportModel em hooks.',
    emptyTitle: 'Nenhum modelo de geração disponível',
    emptyDescription: 'Configure um provider em Console › Providers e clique em Sincronizar, ou adicione um modelo manualmente.',
    placeholder: 'ex.: gpt-4o-mini, claude-sonnet-4-5, qwen2.5:14b',
  },
  {
    id: 'choice',
    label: 'Decisions',
    icon: 'Sparkles',
    description: 'Modelos System 1 de decisão fechada (ex.: Jev / TypeSafe) usados em ctx.decisions de hooks e roteadores — nunca como supportModel.',
    emptyTitle: 'Nenhum modelo de Decisions disponível',
    emptyDescription: 'Configure o provider TypeSafe ou outro provider compatível em Console › Providers e adicione ou sincronize modelos de decisão.',
    placeholder: 'ex.: jev-latest',
  },
  {
    id: 'embedding',
    label: 'Embeddings',
    icon: 'Search',
    description: 'Modelos vetoriais disponíveis para ctx.embeddings em hooks e para busca semântica (RAG) em Knowledge Labs.',
    emptyTitle: 'Nenhum modelo de Embeddings disponível',
    emptyDescription:
      'Adicione um modelo vetorial sob um provider configurado em Console › Providers (ex.: Ollama com nomic-embed-text ou OpenAI com text-embedding-3-small).',
    placeholder: 'ex.: nomic-embed-text, text-embedding-3-small',
  },
  {
    id: 'transcription',
    label: 'Transcrição',
    icon: 'Mic',
    description: 'Modelos de transcrição de áudio (Whisper Local ou provedores remotos compatíveis). Escolha qual modelo usar em Settings › Transcrição.',
    emptyTitle: 'Nenhum modelo de Transcrição disponível',
    emptyDescription: 'Adicione um modelo de transcrição (ex.: whisper-1 em OpenAI/Groq) ou sincronize o provider Whisper Local.',
    placeholder: 'ex.: whisper-1, whisper-large-v3',
  },
];

function effectiveInteractionKind(model: ModelListItem): ModelInteractionKind {
  const kind = model.interactionKind;
  if (kind === 'choice' || kind === 'embedding' || kind === 'transcription') return kind;
  return 'generative';
}

function modelKindChip(kind: ModelInteractionKind): {
  label: string;
  tone: 'default' | 'info' | 'ok' | 'accent';
} {
  switch (kind) {
    case 'choice':
      return { label: 'Decisions', tone: 'accent' };
    case 'embedding':
      return { label: 'Embeddings', tone: 'info' };
    case 'transcription':
      return { label: 'Transcrição', tone: 'ok' };
    default:
      return { label: 'Geração', tone: 'default' };
  }
}

function modelToGridItem(m: ModelListItem): ConsoleCatalogGridItem {
  const kind = effectiveInteractionKind(m);
  const metadataStatus = modelMetadataStatus(m);
  const metadata = modelMetadataBadge(metadataStatus);
  const contextLabel = kind === 'generative' ? formatContextWindow(m.contextWindow) : null;
  const kindBadge = modelKindChip(kind);

  return {
    id: m.id,
    name: m.name,
    meta: contextLabel ?? undefined,
    icon: kind === 'transcription' ? 'Mic' : kind === 'embedding' ? 'Search' : kind === 'choice' ? 'Sparkles' : 'Model',
    badges: (
      <>
        {isSubscriptionModel(m) ? <Chip tone="info">{uiText('components.oauth.subscription.badge.d4e5f6')}</Chip> : null}
        {kind === 'generative' ? <Chip tone={metadata.tone}>{metadata.label}</Chip> : <Chip tone={kindBadge.tone}>{kindBadge.label}</Chip>}
      </>
    ),
  };
}

export function ModelsTab() {
  const navigate = useNavigate();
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
  const deleteModel = trpc.modelRouter.deleteModel.useMutation({
    onSuccess: () => {
      setPendingDelete(null);
      setEditingModelId(null);
      void utils.modelRouter.queryModels.invalidate();
      void utils.agentRouter.queryAgents.invalidate();
      void utils.userSettingsRouter.queryUserSettings.invalidate();
    },
  });

  const [activeCategory, setActiveCategory] = useState<ModelInteractionKind>('generative');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newProviderId, setNewProviderId] = useState('');
  const [newModelName, setNewModelName] = useState('');
  const [newModelKind, setNewModelKind] = useState<ModelInteractionKind>('generative');
  const [newModelError, setNewModelError] = useState<string | null>(null);

  const [pendingDelete, setPendingDelete] = useState<ModelListItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editKind, setEditKind] = useState<ModelInteractionKind>('generative');
  const [editError, setEditError] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const [lastSyncSynced, setLastSyncSynced] = useState<number | null>(null);
  const [lastSyncFailedCount, setLastSyncFailedCount] = useState<number | null>(null);
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [pricingDraft, setPricingDraft] = useState({
    input: '',
    output: '',
    cachedInput: '',
  });

  useEffect(() => {
    if (!userSettings.data?.lastModelsSyncAt) return;
    setLastSyncAt(new Date(userSettings.data.lastModelsSyncAt));
    setLastSyncSynced(userSettings.data.lastModelsSyncedCount ?? 0);
    setLastSyncFailedCount(userSettings.data.lastModelsSyncFailedCount ?? 0);
  }, [userSettings.data?.lastModelsSyncAt, userSettings.data?.lastModelsSyncedCount, userSettings.data?.lastModelsSyncFailedCount]);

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
    const counts: Record<ModelInteractionKind, number> = {
      generative: 0,
      choice: 0,
      embedding: 0,
      transcription: 0,
    };
    for (const model of catalogModels) {
      counts[effectiveInteractionKind(model)] += 1;
    }
    return counts;
  }, [catalogModels]);

  const activeCategoryMeta = MODEL_CATEGORIES.find((cat) => cat.id === activeCategory) ?? MODEL_CATEGORIES[0];

  const hasModelQueryError = models.isError || providers.isError;
  const modelGroups = useMemo<ModelGroup[]>(() => {
    const providerOrder = new Map(availableProviders.map((provider, index) => [provider.id, index]));
    const fallbackProviderOrder = Number.MAX_SAFE_INTEGER;
    const sortedModels = catalogModels
      .filter((model) => effectiveInteractionKind(model) === activeCategory)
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
  }, [activeCategory, availableProviders, catalogModels]);

  const modelSections = useMemo((): ConsoleCatalogGridSection[] => {
    return modelGroups.map((group) => ({
      title: `${group.providerName} (${group.models.length})`,
      items: group.models.map(modelToGridItem),
    }));
  }, [modelGroups]);

  const selectedModel = catalogModels.find((model) => model.id === editingModelId) ?? null;
  const selectModelForEdit = (id: string) => {
    const model = catalogModels.find((candidate) => candidate.id === id);
    if (!model) {
      setEditingModelId(null);
      return;
    }
    setEditingModelId(id);
    setEditName(model.name);
    setEditKind(effectiveInteractionKind(model));
    setEditError(null);
    updateModel.reset();
    setPricingDraft({
      input: model.pricePerMTokensIn?.toString() ?? '',
      output: model.pricePerMTokensOut?.toString() ?? '',
      cachedInput: model.pricePerMTokensCachedIn?.toString() ?? '',
    });
  };

  const openAddForm = () => {
    setNewModelKind(activeCategory);
    setNewModelName('');
    setNewModelError(null);
    createModel.reset();
    if (!newProviderId && selectableProviders.length > 0) {
      const preferred =
        activeCategory === 'choice'
          ? selectableProviders.find((p) => p.name === 'typesafe')
          : activeCategory === 'transcription'
            ? selectableProviders.find((p) => p.name === 'whisper-local' || p.name === 'openai')
            : activeCategory === 'embedding'
              ? selectableProviders.find((p) => p.name === 'ollama' || p.name === 'openai')
              : selectableProviders[0];
      setNewProviderId(preferred?.id ?? selectableProviders[0]?.id ?? '');
    }
    setShowAddForm((prev) => !prev);
  };

  const submitNewModel = async () => {
    if (!newProviderId) {
      setNewModelError('Selecione um provider configurado em Console › Providers.');
      return;
    }
    if (!newModelName.trim()) {
      setNewModelError(uiText('console.the.model.name.cannot.be.empty.3a87a7'));
      return;
    }
    setNewModelError(null);
    try {
      await createModel.mutateAsync({
        providerId: newProviderId,
        name: newModelName.trim(),
        interactionKind: newModelKind,
      });
      setActiveCategory(newModelKind);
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
    try {
      await updateModel.mutateAsync({
        id: selectedModel.id,
        name: editName.trim(),
        interactionKind: editKind,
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

      <Inline align="center" gap={8} wrap>
        <div className={styles.flexOne}>
          <Text as="div" size={13} weight={600}>
            {uiText('models.catalog.availableTitle')}
          </Text>
          <Text as="div" tone="muted" size={11}>
            {uiText('models.catalog.availableDescription')}
            {lastSyncAt ? (
              <>
                {' '}
                {formatLastSyncLabel(lastSyncAt)}
                {lastSyncSynced != null ? ` · ${formatSyncSummary(lastSyncSynced, lastSyncFailedCount ?? 0)}` : null}
              </>
            ) : null}
          </Text>
        </div>
        <Inline gap={6} wrap>
          <Button variant="ghost" size="sm" onClick={() => navigate(projectsHubPath('console', 'providers'))} leftIcon={<Icon name="Tool" size="sm" />}>
            {uiText('models.catalog.manageProviders')}
          </Button>
          <Button variant="default" size="sm" onClick={openAddForm} leftIcon={<Icon name="Plus" size="sm" />}>
            {uiText('models.catalog.addModel')}
          </Button>
          <Button variant="default" size="sm" onClick={() => syncAll.mutate()} disabled={syncAll.isPending} leftIcon={<Icon name="Refresh" size="sm" />}>
            {syncAll.isPending ? uiText('components.syncing.b2c304') : uiText('components.sync.e32f49')}
          </Button>
        </Inline>
      </Inline>

      <div className={styles.categoryTabs} role="tablist" aria-label={uiText('models.catalog.categoriesAria')}>
        {MODEL_CATEGORIES.map((category) => {
          const active = activeCategory === category.id;
          return (
            <button
              key={category.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={active ? `${styles.categoryTab} ${styles.categoryTabActive}` : styles.categoryTab}
              onClick={() => {
                setActiveCategory(category.id);
                setEditingModelId(null);
              }}
            >
              <Icon name={category.icon} size="sm" />
              <span>{category.label}</span>
              <span className={styles.categoryCount}>{countsByCategory[category.id]}</span>
            </button>
          );
        })}
      </div>

      <div className={styles.categoryHint}>{activeCategoryMeta.description}</div>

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
              onChange={(event) => setNewModelKind(event.target.value as ModelInteractionKind)}
            >
              {MODEL_CATEGORIES.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.label}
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
              placeholder={MODEL_CATEGORIES.find((cat) => cat.id === newModelKind)?.placeholder ?? ''}
              disabled={createModel.isPending}
              onChange={(event) => setNewModelName(event.target.value)}
            />
          </label>
          <Inline gap={8} className={styles.fullRow}>
            <Button variant="primary" size="sm" disabled={createModel.isPending} onClick={() => void submitNewModel()}>
              {createModel.isPending ? 'Adicionando…' : 'Salvar no catálogo'}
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

      {activeCategory === 'generative' ? (
        <>
          <CustomModelsSettings />
          <LilkaFreeWizard />
        </>
      ) : null}

      <ConsoleCatalogGrid
        sections={modelSections}
        isLoading={models.isLoading || providers.isLoading}
        loadingSkeletonCount={8}
        emptyTitle={activeCategoryMeta.emptyTitle}
        emptyDescription={activeCategoryMeta.emptyDescription}
        searchPlaceholder={uiText('console.search.models.6297a8')}
        ariaLabel={`Modelos de ${activeCategoryMeta.label}`}
        onItemClick={selectModelForEdit}
        selectedId={editingModelId}
      />

      {selectedModel ? (
        <div className={styles.addModelGrid}>
          <Text as="div" size={12} weight={600} className={styles.fullRow}>
            {uiText('console.edit.model.f12ef3')} {selectedModel.name}
          </Text>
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
              onChange={(event) => setEditKind(event.target.value as ModelInteractionKind)}
            >
              {MODEL_CATEGORIES.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.label}
                </option>
              ))}
            </select>
            <span className={styles.fieldLabelText}>{uiText('models.catalog.categoryHelp')}</span>
          </label>
          {selectedModel.provider?.billingMode === 'metered' ? <div className={styles.fullRow}>{uiText('console.price.per.million.tokens.123728')}</div> : null}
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
    </div>
  );
}

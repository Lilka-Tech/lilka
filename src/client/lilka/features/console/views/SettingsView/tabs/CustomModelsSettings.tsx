import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { LilkaFreeSetupDialog } from '@/client/lilka/features/console/views/AiView/LilkaFreeWizard';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { isLilkaFreeConfigured } from '@/client/lilka/utils/lilka-free-setup.client';
import { isLilkaFreeModel } from '@/server/shared/helpers/lilka-free-model';
import styles from './CustomModelsSettings.module.css';
import { isCustomModelStepEligible } from './custom-model-options';
import { isRouterDraftValid, RouterModelEditor } from './RouterModelEditor';
import { createRouterConfig, type RouterConfig } from './router-model-options';

type Step = { type: 'model'; id: string; credentialId?: string };
type CustomModel = {
  provider?: { name: string } | null;
  id: string;
  name: string;
  executionSequence?: Step[] | null;
  routerConfig?: RouterConfig | null;
};
type Provider = {
  id: string;
  name: string;
  credentials?: { id: string; name: string; configured: boolean }[];
};
type CatalogModel = {
  id: string;
  name: string;
  interactionKind?: string;
  executionSequence?: Step[] | null;
  routerConfig?: RouterConfig | null;
  provider?: Provider | null;
};

function formatRouterModeLabel(mode: RouterConfig['mode']): string {
  if (mode === 'select') return 'seleção';
  if (mode === 'synthesize') return 'síntese';
  return 'seleção ou síntese';
}

function findStepCredentialName(target: CatalogModel | undefined, credentialId: string | undefined, providerList: readonly Provider[]): string {
  if (!credentialId) return 'chave principal';
  const providerId = target?.provider?.id;
  const provider = providerId ? providerList.find((item) => item.id === providerId) : undefined;
  const credential = provider?.credentials?.find((entry) => entry.id === credentialId);
  return credential ? credential.name : 'chave indisponível';
}

function formatExecutionStepLabel(step: Step, catalog: readonly CatalogModel[], providerList: readonly Provider[]): string {
  const target = catalog.find((entry) => entry.id === step.id);
  const modelName = target ? target.name : 'Modelo indisponível';
  return `${modelName} (${findStepCredentialName(target, step.credentialId, providerList)})`;
}

function formatCustomModelSummary(
  model: CustomModel,
  catalog: readonly CatalogModel[],
  providerList: readonly Provider[],
  freeReadyCount: number,
  freeTotalCount: number,
): string | null {
  if (model.routerConfig) {
    return `Router · ${model.routerConfig.candidates.length} participantes · ${formatRouterModeLabel(model.routerConfig.mode)}`;
  }
  if (model.executionSequence?.length) {
    return model.executionSequence.map((step) => formatExecutionStepLabel(step, catalog, providerList)).join(' → ');
  }
  if (isLilkaFreeModel(model)) {
    return freeTotalCount > 0
      ? uiText('lilkaFree.rowSummaryAuto', { ready: freeReadyCount, total: freeTotalCount })
      : uiText('lilkaFree.rowSummaryAutoFallback');
  }
  return null;
}

function resolveStepCredentials(stepId: string, catalog: readonly CatalogModel[], providerList: readonly Provider[]) {
  const selectedModel = catalog.find((model) => model.id === stepId);
  const providerId = selectedModel?.provider?.id;
  const provider = providerId ? providerList.find((item) => item.id === providerId) : undefined;
  return provider?.credentials ?? [];
}

function CustomModelRow({
  model,
  catalog,
  providerList,
  freeReadyCount,
  freeTotalCount,
  busy,
  onOpenFreeHelp,
  onEdit,
  onRequestDelete,
}: {
  model: CustomModel;
  catalog: readonly CatalogModel[];
  providerList: readonly Provider[];
  freeReadyCount: number;
  freeTotalCount: number;
  busy: boolean;
  onOpenFreeHelp: () => void;
  onEdit: (model: CustomModel) => void;
  onRequestDelete: (model: CustomModel) => void;
}) {
  const isFree = isLilkaFreeModel(model);
  const summary = formatCustomModelSummary(model, catalog, providerList, freeReadyCount, freeTotalCount);
  return (
    <div className={styles.modelRow}>
      <span className={styles.modelIcon} aria-hidden="true">
        <Icon name={isFree ? 'Sparkles' : 'Layers'} size="sm" />
      </span>
      <div className={styles.flexOne}>
        <strong className={styles.modelName}>{model.name}</strong>
        {summary ? (
          <Text as="div" size={11} tone="muted">
            {summary}
          </Text>
        ) : null}
      </div>
      <div className={styles.modelActions}>
        {isFree ? (
          <Button size="sm" variant="ghost" disabled={busy} leftIcon={<Icon name="Sliders" size="sm" />} onClick={onOpenFreeHelp}>
            {uiText('lilkaFree.helpConfigure')}
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onEdit(model)}>
          {uiText('common.edit')}
        </Button>
        {!isFree ? (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onRequestDelete(model)}>
            {uiText('common.remove')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function StepTargetSelect({
  stepId,
  index,
  catalog,
  disabled,
  onSelectModel,
}: {
  stepId: string;
  index: number;
  catalog: readonly CatalogModel[];
  disabled: boolean;
  onSelectModel: (modelId: string) => void;
}) {
  const missingTarget = Boolean(stepId) && !catalog.some((entry) => entry.id === stepId);
  return (
    <select
      className={`${INPUT_CLASS} ${styles.growField}`}
      aria-label={`Destino da etapa ${index + 1}`}
      value={stepId}
      disabled={disabled}
      onChange={(event) => onSelectModel(event.target.value)}
    >
      <option value="">{uiText('settings.customModels.step.select')}</option>
      {missingTarget ? <option value={stepId}>{uiText('settings.customModels.step.destinationUnavailable')}</option> : null}
      {catalog.map((model) => (
        <option key={model.id} value={model.id}>
          {model.provider?.name} · {model.name}
        </option>
      ))}
    </select>
  );
}

function StepCredentialSelect({
  step,
  index,
  credentials,
  disabled,
  onSelectCredential,
}: {
  step: Step;
  index: number;
  credentials: readonly { id: string; name: string; configured: boolean }[];
  disabled: boolean;
  onSelectCredential: (credentialId: string | undefined) => void;
}) {
  const credentialId = step.credentialId;
  const missingCredential = Boolean(credentialId) && !credentials.some((credential) => credential.id === credentialId);
  return (
    <select
      className={`${INPUT_CLASS} ${styles.autoWidth}`}
      aria-label={`Chave da etapa ${index + 1}`}
      value={credentialId ?? ''}
      disabled={disabled || !step.id}
      onChange={(event) => onSelectCredential(event.target.value || undefined)}
    >
      <option value="">{uiText('settings.router.primaryKey')}</option>
      {missingCredential ? <option value={credentialId}>{uiText('settings.customModels.step.keyUnavailable')}</option> : null}
      {credentials.map((credential) => (
        <option key={credential.id} value={credential.id}>
          {credential.name}
          {credential.configured ? '' : ' (não configurada)'}
        </option>
      ))}
    </select>
  );
}

function SequenceStepRow({
  step,
  index,
  totalSteps,
  catalog,
  providerList,
  busy,
  onChange,
  onMove,
  onRemove,
}: {
  step: Step;
  index: number;
  totalSteps: number;
  catalog: readonly CatalogModel[];
  providerList: readonly Provider[];
  busy: boolean;
  onChange: (step: Step) => void;
  onMove: (offset: number) => void;
  onRemove: () => void;
}) {
  const credentials = resolveStepCredentials(step.id, catalog, providerList);
  return (
    <Inline wrap gap={8} align="center">
      <Text as="span" size={12}>
        {index === 0 ? '1. Principal' : `${index + 1}. Alternativa`}
      </Text>
      <StepTargetSelect stepId={step.id} index={index} catalog={catalog} disabled={busy} onSelectModel={(id) => onChange({ type: 'model', id })} />
      <StepCredentialSelect
        step={step}
        index={index}
        credentials={credentials}
        disabled={busy}
        onSelectCredential={(credentialId) => onChange({ ...step, credentialId })}
      />
      <Button size="sm" variant="ghost" disabled={busy || index === 0} onClick={() => onMove(-1)}>
        {uiText('common.moveUp')}
      </Button>
      <Button size="sm" variant="ghost" disabled={busy || index === totalSteps - 1} onClick={() => onMove(1)}>
        {uiText('common.moveDown')}
      </Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={onRemove}>
        {uiText('settings.customModels.step.remove')}
      </Button>
    </Inline>
  );
}

export function CustomModelsSettings() {
  const utils = trpc.useUtils();
  const freeSetup = trpc.freeSetupRouter.describeFreeSetup.useQuery();
  const models = trpc.modelRouter.queryModels.useQuery();
  const providers = trpc.providerRouter.queryProviders.useQuery();
  const [draft, setDraft] = useState<{
    id?: string;
    name: string;
    executionSequence: Step[];
    strategy?: 'sequence' | 'router';
    routerConfig?: RouterConfig;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CustomModel | null>(null);
  const [freeHelpOpen, setFreeHelpOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingEditor, setLoadingEditor] = useState(false);
  const refresh = async () => {
    await Promise.all([utils.modelRouter.queryModels.invalidate(), utils.agentRouter.queryAgents.invalidate()]);
  };
  const saveModel = trpc.modelRouter.saveCustomModel.useMutation();
  const remove = trpc.modelRouter.deleteModel.useMutation({
    onSuccess: async () => {
      setPendingDelete(null);
      await refresh();
    },
  });
  const busy = saveModel.isPending || loadingEditor;
  const freeApiKeys = freeSetup.data?.apiKeys ?? [];
  const freeReadyCount = freeApiKeys.filter((step) => step.configured).length;
  const freeTotalCount = freeApiKeys.length;
  const rawCustomList = ((models.data ?? []) as unknown as CatalogModel[]).filter(
    (model) => (model.provider?.name === 'custom-models' || isLilkaFreeModel(model)) && (!isLilkaFreeModel(model) || isLilkaFreeConfigured(freeSetup.data)),
  ) as CustomModel[];
  // Guard against legacy duplicate Lilka Free rows: keep a single canonical entry (preferring one with a custom sequence).
  const freeCandidates = rawCustomList.filter((model) => isLilkaFreeModel(model));
  const canonicalFree = freeCandidates.find((model) => (model.executionSequence?.length ?? 0) > 0) ?? freeCandidates[0] ?? null;
  const customList = rawCustomList.filter((model) => !isLilkaFreeModel(model) || model.id === canonicalFree?.id);
  const customIds = new Set(customList.map((model) => model.id));
  const catalog = ((models.data ?? []) as unknown as CatalogModel[]).filter((model) => isCustomModelStepEligible(model) && !customIds.has(model.id));
  const providerList = (providers.data ?? []) as unknown as Provider[];
  const isEditingLilkaFree = Boolean(draft?.id && customList.some((model) => model.id === draft.id && isLilkaFreeModel(model)));
  const changeStep = (index: number, step: Step) =>
    setDraft(
      (current) =>
        current && {
          ...current,
          executionSequence: current.executionSequence.map((entry, position) => (position === index ? step : entry)),
        },
    );
  const moveStep = (index: number, offset: number) =>
    setDraft((current) => {
      if (!current) return current;
      const next = [...current.executionSequence];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return { ...current, executionSequence: next };
    });
  const allModels = (models.data ?? []) as unknown as CatalogModel[];
  const valid =
    draft?.strategy === 'router'
      ? Boolean(draft.name.trim() && draft.routerConfig && isRouterDraftValid(draft.routerConfig, allModels, providerList))
      : Boolean(
          draft?.name.trim() &&
            draft.executionSequence.length &&
            draft.executionSequence.every((step) => {
              if (!step.id) return false;
              const model = catalog.find((entry) => entry.id === step.id);
              if (!model) return false;
              return (
                !step.credentialId ||
                providerList.find((provider) => provider.id === model.provider?.id)?.credentials?.some((credential) => credential.id === step.credentialId)
              );
            }),
        );
  const save = async () => {
    if (!draft || !valid) return;
    setError(null);
    try {
      const payload = {
        name: draft.name.trim(),
        ...(draft.strategy === 'router'
          ? { routerConfig: draft.routerConfig }
          : { executionSequence: draft.executionSequence, ...(customList.find((model) => model.id === draft.id)?.routerConfig ? { routerConfig: null } : {}) }),
      };
      await saveModel.mutateAsync({
        ...payload,
        ...(draft.id ? { id: draft.id } : {}),
      });
      setDraft(null);
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível salvar o modelo.');
    }
  };

  const startEdit = async (model: CustomModel) => {
    setError(null);
    setLoadingEditor(true);
    try {
      if (model.routerConfig) {
        setDraft({ id: model.id, name: model.name, executionSequence: [], strategy: 'router', routerConfig: structuredClone(model.routerConfig) });
        return;
      }
      const sequence = await utils.modelRouter.queryCustomModelSequence.fetch({
        id: model.id,
      });
      setDraft({
        id: model.id,
        name: model.name,
        executionSequence: (sequence as unknown as Array<{ type: string; id: string; credentialId?: string }>)
          .filter((step) => step.type === 'model')
          .map((step) => ({ type: 'model' as const, id: step.id, ...(step.credentialId ? { credentialId: step.credentialId } : {}) })),
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível carregar a sequência.');
    } finally {
      setLoadingEditor(false);
    }
  };

  const requestDelete = (model: CustomModel) => {
    remove.reset();
    setPendingDelete(model);
  };

  return (
    <section className={styles.section} aria-label={uiText('settings.customModels.title')}>
      <div className={styles.sectionHeader}>
        <div className={styles.sectionHeading}>
          <span className={styles.sectionTitle}>{uiText('settings.customModels.title')}</span>
          <span className={styles.sectionSubtitle}>{uiText('settings.customModels.description')}</span>
        </div>
        <Button
          size="sm"
          variant="ghost"
          leftIcon={<Icon name="Plus" size="sm" />}
          onClick={() => {
            setError(null);
            setDraft({
              name: '',
              executionSequence: [{ type: 'model', id: '' }],
            });
          }}
          disabled={busy}
        >
          {uiText('settings.customModels.create')}
        </Button>
      </div>
      {models.isError ? <InlineStatus tone="error">{models.error.message}</InlineStatus> : null}
      {models.isLoading ? (
        <Text as="div" size={12} tone="muted">
          {uiText('settings.customModels.loading')}
        </Text>
      ) : customList.length === 0 ? (
        <Text as="div" size={12} tone="muted">
          {uiText('settings.customModels.empty')}
        </Text>
      ) : (
        <div className={styles.listPanel}>
          {customList.map((model) => (
            <CustomModelRow
              key={model.id}
              model={model}
              catalog={catalog}
              providerList={providerList}
              freeReadyCount={freeReadyCount}
              freeTotalCount={freeTotalCount}
              busy={busy}
              onOpenFreeHelp={() => setFreeHelpOpen(true)}
              onEdit={(target) => void startEdit(target)}
              onRequestDelete={requestDelete}
            />
          ))}
        </div>
      )}
      {error && !draft ? <InlineStatus tone="error">{error}</InlineStatus> : null}
      {draft ? (
        <div className={styles.editor}>
          {isEditingLilkaFree ? (
            <Inline align="center" justify="between" gap={8} wrap>
              <Text as="span" size={12} tone="muted">
                {freeTotalCount > 0
                  ? uiText('lilkaFree.providersProgress', { ready: freeReadyCount, total: freeTotalCount })
                  : uiText('lilkaFree.automaticDefaults')}
              </Text>
              <Button size="sm" variant="ghost" disabled={busy} leftIcon={<Icon name="Info" size="sm" />} onClick={() => setFreeHelpOpen(true)}>
                {uiText('lilkaFree.helpConfigure')}
              </Button>
            </Inline>
          ) : null}
          <label>
            {uiText('settings.customModels.nameLabel')}
            <input
              className={INPUT_CLASS}
              value={draft.name}
              disabled={busy || isEditingLilkaFree}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </label>
          <label>
            {uiText('settings.customModels.typeLabel')}
            <select
              className={INPUT_CLASS}
              aria-label={uiText('settings.customModels.typeLabel')}
              value={draft.strategy ?? 'sequence'}
              disabled={busy || isEditingLilkaFree}
              onChange={(event) =>
                setDraft({ ...draft, strategy: event.target.value as 'sequence' | 'router', routerConfig: draft.routerConfig ?? createRouterConfig() })
              }
            >
              <option value="sequence">{uiText('settings.customModels.type.sequence')}</option>
              <option value="router">{uiText('settings.customModels.type.router')}</option>
            </select>
          </label>
          {draft.strategy === 'router' && draft.routerConfig ? (
            <RouterModelEditor
              config={draft.routerConfig}
              models={allModels}
              providers={providerList}
              disabled={busy}
              onChange={(routerConfig) => setDraft({ ...draft, routerConfig })}
            />
          ) : null}
          {draft.strategy !== 'router' &&
            draft.executionSequence.map((step, index) => (
              <SequenceStepRow
                // biome-ignore lint/suspicious/noArrayIndexKey: Rows contain controlled inputs and intentionally retain focus by sequence position.
                key={index}
                step={step}
                index={index}
                totalSteps={draft.executionSequence.length}
                catalog={catalog}
                providerList={providerList}
                busy={busy}
                onChange={(nextStep) => changeStep(index, nextStep)}
                onMove={(offset) => moveStep(index, offset)}
                onRemove={() =>
                  setDraft({
                    ...draft,
                    executionSequence: draft.executionSequence.filter((_, position) => position !== index),
                  })
                }
              />
            ))}
          {models.isError || providers.isError ? <InlineStatus tone="error">{uiText('settings.customModels.loadError')}</InlineStatus> : null}
          <Inline gap={8} align="stretch">
            {draft.strategy !== 'router' ? (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => setDraft({ ...draft, executionSequence: [...draft.executionSequence, { type: 'model', id: '' }] })}
              >
                {uiText('settings.customModels.step.add')}
              </Button>
            ) : null}
            <Button size="sm" variant="primary" disabled={busy || !valid || models.isError || providers.isError} onClick={() => void save()}>
              {busy ? 'Salvando…' : 'Salvar modelo'}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDraft(null)}>
              {uiText('common.cancel')}
            </Button>
          </Inline>
          {error ? <InlineStatus tone="error">{error}</InlineStatus> : null}
        </div>
      ) : null}
      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title={uiText('settings.customModels.delete.title')}
        message={`Remover “${pendingDelete?.name ?? ''}”? Modelos em uso precisam ser substituídos antes da remoção.`}
        confirmLabel="Remover"
        cancelLabel="Cancelar"
        variant="danger"
        isPending={remove.isPending}
        errorMessage={remove.error?.message ?? null}
        onConfirm={() => pendingDelete && remove.mutate({ id: pendingDelete.id })}
        onCancel={() => {
          if (!remove.isPending) setPendingDelete(null);
        }}
      />
      <LilkaFreeSetupDialog
        open={freeHelpOpen}
        onClose={() => {
          setFreeHelpOpen(false);
          void Promise.all([
            utils.freeSetupRouter.describeFreeSetup.invalidate(),
            utils.modelRouter.queryModels.invalidate(),
            utils.providerRouter.queryProviders.invalidate(),
          ]);
        }}
      />
    </section>
  );
}

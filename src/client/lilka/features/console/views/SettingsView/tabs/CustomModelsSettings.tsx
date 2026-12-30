import { useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { isLilkaFreeConfigured, readLilkaFreeSetupDone, writeLilkaFreeSetupDone } from '@/client/lilka/utils/lilka-free-setup.client';
import { isLilkaFreeModel } from '@/server/shared/helpers/lilka-free-model';
import styles from './CustomModelsSettings.module.css';
import { isCustomModelStepEligible } from './custom-model-options';
import { type FreeProviderStep, LilkaFreeProvidersPanel } from './LilkaFreeProvidersPanel';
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
type DraftState = {
  id?: string;
  name: string;
  executionSequence: Step[];
  strategy?: 'sequence' | 'router';
  routerConfig?: RouterConfig;
};

const MAX_PREVIEW_PILLS = 5;
const MAX_PROVIDER_PILLS = 6;
const STEP_FILTER_THRESHOLD = 6;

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

function stepMatchesQuery(step: Step, query: string, catalog: readonly CatalogModel[], providerList: readonly Provider[]): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  const target = catalog.find((entry) => entry.id === step.id);
  const text = `${target?.provider?.name ?? ''} ${target?.name ?? ''} ${findStepCredentialName(target, step.credentialId, providerList)}`.toLowerCase();
  return text.includes(normalized);
}

function resolveStepCredentials(stepId: string, catalog: readonly CatalogModel[], providerList: readonly Provider[]) {
  const selectedModel = catalog.find((model) => model.id === stepId);
  const providerId = selectedModel?.provider?.id;
  const provider = providerId ? providerList.find((item) => item.id === providerId) : undefined;
  return provider?.credentials ?? [];
}

function countModelsByProvider(models: readonly CatalogModel[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const model of models) {
    const providerName = model.provider?.name?.toLowerCase();
    if (!providerName) continue;
    counts.set(providerName, (counts.get(providerName) ?? 0) + 1);
  }
  return counts;
}

function StepPillPreview({ steps, catalog, providerList }: { steps: readonly Step[]; catalog: readonly CatalogModel[]; providerList: readonly Provider[] }) {
  const visible = steps.slice(0, MAX_PREVIEW_PILLS);
  const remaining = steps.length - visible.length;
  return (
    <ol className={styles.pillList}>
      {visible.map((step, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: Preview steps can intentionally repeat the same model/key pair.
        <li key={index} className={styles.pillItem}>
          {index > 0 ? (
            <span className={styles.pillArrow} aria-hidden="true">
              →
            </span>
          ) : null}
          <span>{formatExecutionStepLabel(step, catalog, providerList)}</span>
        </li>
      ))}
      {remaining > 0 ? <li className={styles.morePill}>{uiText('settings.customModels.moreSteps', { count: remaining })}</li> : null}
    </ol>
  );
}

function ActiveProviderPills({ steps }: { steps: readonly FreeProviderStep[] }) {
  const active = steps.filter((step) => step.configured);
  if (active.length === 0) return null;
  const visible = active.slice(0, MAX_PROVIDER_PILLS);
  const remaining = active.length - visible.length;
  return (
    <ul className={styles.pillList}>
      {visible.map((step) => (
        <li key={step.provider} className={styles.pillItem}>
          <span>{step.displayName}</span>
        </li>
      ))}
      {remaining > 0 ? <li className={styles.morePill}>{uiText('lilkaFree.moreProviders', { count: remaining })}</li> : null}
    </ul>
  );
}

function LilkaFreeStatusBadges({
  hasCustomSequence,
  setupDone,
  readyCount,
  totalCount,
  poolModelCount,
}: {
  hasCustomSequence: boolean;
  setupDone: boolean;
  readyCount: number;
  totalCount: number;
  poolModelCount: number | null;
}) {
  const showProgressChip = !setupDone && totalCount > 0;
  return (
    <>
      <Chip tone="accent">{uiText(hasCustomSequence ? 'lilkaFree.modeCustom' : 'lilkaFree.modeAuto')}</Chip>
      {setupDone && <Chip tone="ok">{uiText('lilkaFree.setupDoneBadge')}</Chip>}
      {showProgressChip && <Chip tone="ok">{uiText('lilkaFree.providersChip', { ready: readyCount, total: totalCount })}</Chip>}
      {poolModelCount !== null && poolModelCount > 0 && <Chip>{uiText('lilkaFree.modelsChip', { count: poolModelCount })}</Chip>}
    </>
  );
}

function LilkaFreeCardBody({
  model,
  freeApiKeys,
  catalog,
  providerList,
}: {
  model: CustomModel;
  freeApiKeys: readonly FreeProviderStep[];
  catalog: readonly CatalogModel[];
  providerList: readonly Provider[];
}) {
  const readyCount = freeApiKeys.filter((step) => step.configured).length;
  const totalCount = freeApiKeys.length;
  const customSteps = model.executionSequence ?? [];
  const hasCustom = customSteps.length > 0;
  const autoSummary =
    totalCount > 0 ? uiText('lilkaFree.rowSummaryAuto', { ready: readyCount, total: totalCount }) : uiText('lilkaFree.rowSummaryAutoFallback');
  return (
    <>
      <Text as="div" size={12} tone="muted">
        {hasCustom ? uiText('settings.customModels.stepsCount', { count: customSteps.length }) : autoSummary}
      </Text>
      {hasCustom ? <StepPillPreview steps={customSteps} catalog={catalog} providerList={providerList} /> : <ActiveProviderPills steps={freeApiKeys} />}
    </>
  );
}

function LilkaFreeCard({
  model,
  freeApiKeys,
  modelCountsByProvider,
  catalog,
  providerList,
  poolModelCount,
  setupDone,
  busy,
  onToggleSetupDone,
  onKeySaved,
  onRestoreAuto,
  onEdit,
}: {
  model: CustomModel;
  freeApiKeys: readonly FreeProviderStep[];
  modelCountsByProvider: ReadonlyMap<string, number>;
  catalog: readonly CatalogModel[];
  providerList: readonly Provider[];
  poolModelCount: number | null;
  setupDone: boolean;
  busy: boolean;
  onToggleSetupDone: (done: boolean) => void;
  onKeySaved: () => Promise<void>;
  onRestoreAuto: () => void;
  onEdit: (model: CustomModel) => void;
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [providersOpen, setProvidersOpen] = useState(false);
  const readyCount = freeApiKeys.filter((step) => step.configured).length;
  const hasCustomSequence = Boolean(model.executionSequence?.length);

  const toggleProviders = () => {
    const details = detailsRef.current;
    if (!details) return;
    details.open = !details.open;
    setProvidersOpen(details.open);
  };

  return (
    <article className={styles.freeCard}>
      <div className={styles.cardTop}>
        <div className={styles.cardIdentity}>
          <span className={styles.modelIcon} aria-hidden="true">
            <Icon name="Sparkles" size="sm" />
          </span>
          <div className={styles.cardMeta}>
            <div className={styles.titleRow}>
              <strong className={styles.modelName}>{model.name}</strong>
              <LilkaFreeStatusBadges
                hasCustomSequence={hasCustomSequence}
                setupDone={setupDone}
                readyCount={readyCount}
                totalCount={freeApiKeys.length}
                poolModelCount={poolModelCount}
              />
            </div>
            <LilkaFreeCardBody model={model} freeApiKeys={freeApiKeys} catalog={catalog} providerList={providerList} />
          </div>
        </div>
        <div className={styles.modelActions}>
          {hasCustomSequence && (
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onRestoreAuto}>
              {uiText('lilkaFree.restoreAuto')}
            </Button>
          )}
          <Button type="button" size="sm" variant="default" disabled={busy} onClick={() => onEdit(model)}>
            {uiText('settings.customModels.editSequence')}
          </Button>
          {freeApiKeys.length > 0 && (
            <Button type="button" size="sm" variant="default" aria-expanded={providersOpen} disabled={busy} onClick={toggleProviders}>
              {uiText('settings.customModels.manage')}
            </Button>
          )}
        </div>
      </div>
      <LilkaFreeProvidersPanel
        detailsRef={detailsRef}
        onOpenChange={setProvidersOpen}
        steps={freeApiKeys}
        modelCountsByProvider={modelCountsByProvider}
        setupDone={setupDone}
        onToggleSetupDone={onToggleSetupDone}
        onKeySaved={onKeySaved}
      />
    </article>
  );
}

function resolveCustomModelMeta(model: CustomModel, allModels: readonly CatalogModel[]) {
  const router = model.routerConfig;
  if (!router) {
    return {
      isRouter: false,
      decisionName: null,
      badgeLabel: uiText('settings.customModels.typeBadge.sequence', { count: model.executionSequence?.length ?? 0 }),
    };
  }
  const decisionTarget = allModels.find((item) => item.id === router.decisionModel.id);
  return {
    isRouter: true,
    decisionName: decisionTarget?.name ?? null,
    badgeLabel: uiText('settings.customModels.typeBadge.router', {
      count: router.candidates.length,
      mode: formatRouterModeLabel(router.mode),
    }),
  };
}

function CustomModelCard({
  model,
  catalog,
  allModels,
  providerList,
  busy,
  onEdit,
  onRequestDelete,
}: {
  model: CustomModel;
  catalog: readonly CatalogModel[];
  allModels: readonly CatalogModel[];
  providerList: readonly Provider[];
  busy: boolean;
  onEdit: (model: CustomModel) => void;
  onRequestDelete: (model: CustomModel) => void;
}) {
  const { isRouter, decisionName, badgeLabel } = resolveCustomModelMeta(model, allModels);
  const steps = model.executionSequence ?? [];

  return (
    <article className={styles.customCard}>
      <div className={styles.cardTop}>
        <div className={styles.cardIdentity}>
          <span className={styles.modelIcon} aria-hidden="true">
            <Icon name={isRouter ? 'Split' : 'Layers'} size="sm" />
          </span>
          <div className={styles.cardMeta}>
            <div className={styles.titleRow}>
              <strong className={styles.modelName}>{model.name}</strong>
              <Chip tone={isRouter ? 'info' : 'default'}>{badgeLabel}</Chip>
              {decisionName && <Chip>{uiText('settings.customModels.decisionLabel', { name: decisionName })}</Chip>}
            </div>
            {steps.length > 0 && <StepPillPreview steps={steps} catalog={catalog} providerList={providerList} />}
          </div>
        </div>
        <div className={styles.modelActions}>
          <Button type="button" size="sm" variant="default" disabled={busy} onClick={() => onEdit(model)}>
            {isRouter ? uiText('common.edit') : uiText('settings.customModels.editSequence')}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onRequestDelete(model)}>
            {uiText('common.remove')}
          </Button>
        </div>
      </div>
    </article>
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
    <div className={styles.stepRow}>
      <span className={styles.stepIndex}>{index === 0 ? '1. Principal' : `${index + 1}. Alternativa`}</span>
      <StepTargetSelect stepId={step.id} index={index} catalog={catalog} disabled={busy} onSelectModel={(id) => onChange({ type: 'model', id })} />
      <StepCredentialSelect
        step={step}
        index={index}
        credentials={credentials}
        disabled={busy}
        onSelectCredential={(credentialId) => onChange({ ...step, credentialId })}
      />
      <Button type="button" size="sm" variant="ghost" disabled={busy || index === 0} onClick={() => onMove(-1)}>
        {uiText('common.moveUp')}
      </Button>
      <Button type="button" size="sm" variant="ghost" disabled={busy || index === totalSteps - 1} onClick={() => onMove(1)}>
        {uiText('common.moveDown')}
      </Button>
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onRemove}>
        {uiText('settings.customModels.step.remove')}
      </Button>
    </div>
  );
}

function EditorFreeBanner({
  visible,
  freeReadyCount,
  freeTotalCount,
  canRestoreAuto,
  busy,
  onRestoreAuto,
}: {
  visible: boolean;
  freeReadyCount: number;
  freeTotalCount: number;
  canRestoreAuto: boolean;
  busy: boolean;
  onRestoreAuto: () => void;
}) {
  if (!visible) return null;
  const label =
    freeTotalCount > 0 ? uiText('lilkaFree.providersProgress', { ready: freeReadyCount, total: freeTotalCount }) : uiText('lilkaFree.automaticDefaults');
  return (
    <Inline align="center" justify="between" gap={8} wrap>
      <Text as="span" size={12} tone="muted">
        {label}
      </Text>
      {canRestoreAuto && (
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onRestoreAuto}>
          {uiText('lilkaFree.restoreAuto')}
        </Button>
      )}
    </Inline>
  );
}

function EditorErrorBanners({ loadError, error }: { loadError: boolean; error: string | null }) {
  if (!loadError && !error) return null;
  return (
    <>
      {loadError && <InlineStatus tone="error">{uiText('settings.customModels.loadError')}</InlineStatus>}
      {error && <InlineStatus tone="error">{error}</InlineStatus>}
    </>
  );
}

function SequenceStepsSection({
  steps,
  stepFilter,
  catalog,
  providerList,
  busy,
  onFilterChange,
  onChangeStep,
  onMoveStep,
  onRemoveStep,
}: {
  steps: readonly Step[];
  stepFilter: string;
  catalog: readonly CatalogModel[];
  providerList: readonly Provider[];
  busy: boolean;
  onFilterChange: (value: string) => void;
  onChangeStep: (index: number, step: Step) => void;
  onMoveStep: (index: number, offset: number) => void;
  onRemoveStep: (index: number) => void;
}) {
  const showStepFilter = steps.length > STEP_FILTER_THRESHOLD;
  const visibleSteps = steps
    .map((step, index) => ({ step, index }))
    .filter(({ step }) => !showStepFilter || stepMatchesQuery(step, stepFilter, catalog, providerList));

  return (
    <>
      <div className={styles.stepsToolbar}>
        <Chip>{uiText('settings.customModels.stepsCount', { count: steps.length })}</Chip>
        {showStepFilter && (
          <input
            type="search"
            className={`${INPUT_CLASS} ${styles.stepsFilterInput}`}
            aria-label={uiText('settings.customModels.filterSteps')}
            placeholder={uiText('settings.customModels.filterSteps')}
            value={stepFilter}
            onChange={(event) => onFilterChange(event.target.value)}
          />
        )}
      </div>
      <div className={styles.stepsScroll}>
        {visibleSteps.length === 0 ? (
          <Text as="div" size={12} tone="muted">
            {uiText('settings.customModels.noMatchingSteps')}
          </Text>
        ) : (
          visibleSteps.map(({ step, index }) => (
            <SequenceStepRow
              key={index}
              step={step}
              index={index}
              totalSteps={steps.length}
              catalog={catalog}
              providerList={providerList}
              busy={busy}
              onChange={(nextStep) => onChangeStep(index, nextStep)}
              onMove={(offset) => onMoveStep(index, offset)}
              onRemove={() => onRemoveStep(index)}
            />
          ))
        )}
      </div>
    </>
  );
}

function EditorActionsBar({
  isRouter,
  busy,
  valid,
  loadError,
  onAddStep,
  onSave,
  onCancel,
}: {
  isRouter: boolean;
  busy: boolean;
  valid: boolean;
  loadError: boolean;
  onAddStep: () => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <Inline gap={8} align="stretch" wrap>
      {!isRouter && (
        <Button type="button" size="sm" disabled={busy} onClick={onAddStep}>
          {uiText('settings.customModels.step.add')}
        </Button>
      )}
      <Button type="button" size="sm" variant="primary" disabled={busy || !valid || loadError} onClick={onSave}>
        {busy ? uiText('settings.customModels.savingModel') : uiText('settings.customModels.saveModel')}
      </Button>
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
        {uiText('common.cancel')}
      </Button>
    </Inline>
  );
}

function EditorIdentityFields({
  draft,
  busy,
  isEditingLilkaFree,
  onChangeDraft,
}: {
  draft: DraftState;
  busy: boolean;
  isEditingLilkaFree: boolean;
  onChangeDraft: (next: DraftState) => void;
}) {
  const locked = busy || isEditingLilkaFree;
  return (
    <div className={styles.editorHeaderGrid}>
      <label className={styles.editorField}>
        <span>{uiText('settings.customModels.nameLabel')}</span>
        <input className={INPUT_CLASS} value={draft.name} disabled={locked} onChange={(event) => onChangeDraft({ ...draft, name: event.target.value })} />
      </label>
      <label className={styles.editorField}>
        <span>{uiText('settings.customModels.typeLabel')}</span>
        <select
          className={INPUT_CLASS}
          aria-label={uiText('settings.customModels.typeLabel')}
          value={draft.strategy ?? 'sequence'}
          disabled={locked}
          onChange={(event) =>
            onChangeDraft({ ...draft, strategy: event.target.value as 'sequence' | 'router', routerConfig: draft.routerConfig ?? createRouterConfig() })
          }
        >
          <option value="sequence">{uiText('settings.customModels.type.sequence')}</option>
          <option value="router">{uiText('settings.customModels.type.router')}</option>
        </select>
      </label>
    </div>
  );
}

function EditorStrategyBody({
  draft,
  stepFilter,
  catalog,
  allModels,
  providerList,
  busy,
  onChangeDraft,
  onFilterChange,
  onChangeStep,
  onMoveStep,
  onRemoveStep,
}: {
  draft: DraftState;
  stepFilter: string;
  catalog: readonly CatalogModel[];
  allModels: readonly CatalogModel[];
  providerList: readonly Provider[];
  busy: boolean;
  onChangeDraft: (next: DraftState) => void;
  onFilterChange: (value: string) => void;
  onChangeStep: (index: number, step: Step) => void;
  onMoveStep: (index: number, offset: number) => void;
  onRemoveStep: (index: number) => void;
}) {
  if (draft.strategy === 'router' && draft.routerConfig) {
    return (
      <RouterModelEditor
        config={draft.routerConfig}
        models={[...allModels]}
        providers={[...providerList]}
        disabled={busy}
        onChange={(routerConfig) => onChangeDraft({ ...draft, routerConfig })}
      />
    );
  }
  return (
    <SequenceStepsSection
      steps={draft.executionSequence}
      stepFilter={stepFilter}
      catalog={catalog}
      providerList={providerList}
      busy={busy}
      onFilterChange={onFilterChange}
      onChangeStep={onChangeStep}
      onMoveStep={onMoveStep}
      onRemoveStep={onRemoveStep}
    />
  );
}

type EditorFreeContext = {
  isEditingLilkaFree: boolean;
  canRestoreAuto: boolean;
  freeReadyCount: number;
  freeTotalCount: number;
  onRestoreAuto: () => void;
};

type EditorDataContext = {
  catalog: readonly CatalogModel[];
  allModels: readonly CatalogModel[];
  providerList: readonly Provider[];
};

type EditorStatusContext = {
  busy: boolean;
  valid: boolean;
  loadError: boolean;
  error: string | null;
};

type EditorActionsContext = {
  onChangeDraft: (next: DraftState) => void;
  onAddStep: () => void;
  onChangeStep: (index: number, step: Step) => void;
  onMoveStep: (index: number, offset: number) => void;
  onRemoveStep: (index: number) => void;
  onSave: () => void;
  onCancel: () => void;
};

function CustomModelEditor({
  draft,
  free,
  data,
  status,
  actions,
}: {
  draft: DraftState;
  free: EditorFreeContext;
  data: EditorDataContext;
  status: EditorStatusContext;
  actions: EditorActionsContext;
}) {
  const [stepFilter, setStepFilter] = useState('');
  const isRouter = draft.strategy === 'router';

  return (
    <div className={styles.editor}>
      <EditorFreeBanner
        visible={free.isEditingLilkaFree}
        freeReadyCount={free.freeReadyCount}
        freeTotalCount={free.freeTotalCount}
        canRestoreAuto={free.canRestoreAuto}
        busy={status.busy}
        onRestoreAuto={free.onRestoreAuto}
      />
      <EditorIdentityFields draft={draft} busy={status.busy} isEditingLilkaFree={free.isEditingLilkaFree} onChangeDraft={actions.onChangeDraft} />
      <EditorStrategyBody
        draft={draft}
        stepFilter={stepFilter}
        catalog={data.catalog}
        allModels={data.allModels}
        providerList={data.providerList}
        busy={status.busy}
        onChangeDraft={actions.onChangeDraft}
        onFilterChange={setStepFilter}
        onChangeStep={actions.onChangeStep}
        onMoveStep={actions.onMoveStep}
        onRemoveStep={actions.onRemoveStep}
      />
      <EditorErrorBanners loadError={status.loadError} error={null} />
      <EditorActionsBar
        isRouter={isRouter}
        busy={status.busy}
        valid={status.valid}
        loadError={status.loadError}
        onAddStep={actions.onAddStep}
        onSave={actions.onSave}
        onCancel={actions.onCancel}
      />
      <EditorErrorBanners loadError={false} error={status.error} />
    </div>
  );
}

function isSequenceDraftValid(draft: DraftState, catalog: readonly CatalogModel[], providerList: readonly Provider[]): boolean {
  if (!draft.name.trim() || !draft.executionSequence.length) return false;
  return draft.executionSequence.every((step) => {
    if (!step.id) return false;
    const model = catalog.find((entry) => entry.id === step.id);
    if (!model) return false;
    return (
      !step.credentialId ||
      providerList.find((provider) => provider.id === model.provider?.id)?.credentials?.some((credential) => credential.id === step.credentialId)
    );
  });
}

export function CustomModelsSettings() {
  const utils = trpc.useUtils();
  const freeSetup = trpc.freeSetupRouter.describeFreeSetup.useQuery();
  const models = trpc.modelRouter.queryModels.useQuery();
  const providers = trpc.providerRouter.queryProviders.useQuery();
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CustomModel | null>(null);
  const [setupDone, setSetupDone] = useState<boolean>(() => readLilkaFreeSetupDone());
  const [error, setError] = useState<string | null>(null);
  const [loadingEditor, setLoadingEditor] = useState(false);

  const allModels = (models.data ?? []) as unknown as CatalogModel[];
  const freeApiKeys = (freeSetup.data?.apiKeys ?? []) as FreeProviderStep[];
  const rawCustomList = allModels.filter(
    (model) => (model.provider?.name === 'custom-models' || isLilkaFreeModel(model)) && (!isLilkaFreeModel(model) || isLilkaFreeConfigured(freeSetup.data)),
  ) as CustomModel[];
  const freeCandidates = rawCustomList.filter((model) => isLilkaFreeModel(model));
  const canonicalFree = freeCandidates.find((model) => (model.executionSequence?.length ?? 0) > 0) ?? freeCandidates[0] ?? null;
  const customList = rawCustomList.filter((model) => !isLilkaFreeModel(model) || model.id === canonicalFree?.id);
  const customIds = new Set(customList.map((model) => model.id));
  const catalog = allModels.filter((model) => isCustomModelStepEligible(model) && !customIds.has(model.id));
  const providerList = (providers.data ?? []) as unknown as Provider[];
  const modelCountsByProvider = useMemo(() => countModelsByProvider(allModels), [allModels]);

  const freeSequence = trpc.modelRouter.queryCustomModelSequence.useQuery({ id: canonicalFree?.id ?? '' }, { enabled: Boolean(canonicalFree?.id) });
  const poolModelCount = Array.isArray(freeSequence.data) ? freeSequence.data.length : null;

  const refresh = async () => {
    await Promise.all([
      utils.modelRouter.queryModels.invalidate(),
      utils.agentRouter.queryAgents.invalidate(),
      utils.modelRouter.queryCustomModelSequence.invalidate(),
    ]);
  };
  const refreshAfterFreeKey = async () => {
    await Promise.all([
      utils.freeSetupRouter.describeFreeSetup.invalidate(),
      utils.modelRouter.queryModels.invalidate(),
      utils.modelRouter.queryCustomModelSequence.invalidate(),
      utils.providerRouter.queryProviders.invalidate(),
    ]);
  };

  const saveModel = trpc.modelRouter.saveCustomModel.useMutation();
  const remove = trpc.modelRouter.deleteModel.useMutation({
    onSuccess: async () => {
      setPendingDelete(null);
      await refresh();
    },
  });
  const busy = saveModel.isPending || loadingEditor;
  const freeReadyCount = freeApiKeys.filter((step) => step.configured).length;
  const freeTotalCount = freeApiKeys.length;
  const isEditingLilkaFree = Boolean(draft?.id && customList.some((model) => model.id === draft.id && isLilkaFreeModel(model)));
  const canRestoreAuto = Boolean(canonicalFree?.executionSequence?.length);

  const toggleSetupDone = (done: boolean) => {
    setSetupDone(done);
    writeLilkaFreeSetupDone(done);
  };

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

  const valid =
    draft?.strategy === 'router'
      ? Boolean(draft.name.trim() && draft.routerConfig && isRouterDraftValid(draft.routerConfig, allModels, providerList))
      : Boolean(draft && isSequenceDraftValid(draft, catalog, providerList));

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
      await saveModel.mutateAsync({ ...payload, ...(draft.id ? { id: draft.id } : {}) });
      setDraft(null);
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível salvar o modelo.');
    }
  };

  const restoreLilkaFreeAuto = async () => {
    if (!canonicalFree || busy) return;
    setError(null);
    try {
      await saveModel.mutateAsync({ id: canonicalFree.id, name: canonicalFree.name, executionSequence: null });
      if (draft?.id === canonicalFree.id) setDraft(null);
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível restaurar o modo automático.');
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
      const sequence = await utils.modelRouter.queryCustomModelSequence.fetch({ id: model.id });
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

  return (
    <section className={styles.section} aria-label={uiText('settings.customModels.title')}>
      <div className={styles.sectionHeader}>
        <div className={styles.sectionHeading}>
          <h2 className={styles.sectionTitle}>{uiText('settings.customModels.title')}</h2>
          <p className={styles.sectionSubtitle}>{uiText('settings.customModels.description')}</p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="default"
          leftIcon={<Icon name="Plus" size="sm" aria-hidden="true" />}
          onClick={() => {
            setError(null);
            setDraft({ name: '', executionSequence: [{ type: 'model', id: '' }] });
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
        <div className={styles.cardList}>
          {customList.map((model) =>
            isLilkaFreeModel(model) ? (
              <LilkaFreeCard
                key={model.id}
                model={model}
                freeApiKeys={freeApiKeys}
                modelCountsByProvider={modelCountsByProvider}
                catalog={catalog}
                providerList={providerList}
                poolModelCount={poolModelCount}
                setupDone={setupDone}
                busy={busy}
                onToggleSetupDone={toggleSetupDone}
                onKeySaved={refreshAfterFreeKey}
                onRestoreAuto={() => void restoreLilkaFreeAuto()}
                onEdit={(target) => void startEdit(target)}
              />
            ) : (
              <CustomModelCard
                key={model.id}
                model={model}
                catalog={catalog}
                allModels={allModels}
                providerList={providerList}
                busy={busy}
                onEdit={(target) => void startEdit(target)}
                onRequestDelete={(target) => {
                  remove.reset();
                  setPendingDelete(target);
                }}
              />
            ),
          )}
        </div>
      )}
      {error && !draft ? <InlineStatus tone="error">{error}</InlineStatus> : null}
      {draft ? (
        <CustomModelEditor
          draft={draft}
          free={{
            isEditingLilkaFree,
            canRestoreAuto,
            freeReadyCount,
            freeTotalCount,
            onRestoreAuto: () => void restoreLilkaFreeAuto(),
          }}
          data={{ catalog, allModels, providerList }}
          status={{
            busy,
            valid,
            loadError: models.isError || providers.isError,
            error,
          }}
          actions={{
            onChangeDraft: setDraft,
            onAddStep: () => setDraft({ ...draft, executionSequence: [...draft.executionSequence, { type: 'model', id: '' }] }),
            onChangeStep: changeStep,
            onMoveStep: moveStep,
            onRemoveStep: (index) => setDraft({ ...draft, executionSequence: draft.executionSequence.filter((_, position) => position !== index) }),
            onSave: () => void save(),
            onCancel: () => setDraft(null),
          }}
        />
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
    </section>
  );
}

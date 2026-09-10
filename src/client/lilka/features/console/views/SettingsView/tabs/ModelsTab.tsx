import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem, type ConsoleCatalogGridSection } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import {
  formatContextWindow,
  formatLastSyncLabel,
  formatSyncSummary,
  type ModelListItem,
  modelMetadataBadge,
  modelMetadataStatus,
} from '@/client/lilka/features/console/modelPresentation';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

type ModelGroup = {
  key: string;
  providerName: string;
  models: ModelListItem[];
};

const addModelGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
  alignItems: 'end',
  gap: 8,
  padding: 10,
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  background: 'var(--lk-bg-2)',
  minWidth: 0,
};

const fieldLabelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  minWidth: 0,
};

const fieldLabelTextStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
};

const providerDisplayName = (providerName?: string | null) => {
  if (!providerName) return uiText('console.no.provider.906591');
  if (providerName === 'openai-account') return uiText('components.openai.chatgpt.subscription.2790d5');
  if (providerName === 'github-copilot-account') return 'GitHub Copilot (subscription)';
  return providerName;
};

function modelToGridItem(m: ModelListItem): ConsoleCatalogGridItem {
  const metadataStatus = modelMetadataStatus(m);
  const metadata = modelMetadataBadge(metadataStatus);
  const contextLabel = formatContextWindow(m.contextWindow);
  const isSubscription = m.provider?.billingMode === 'subscription';

  return {
    id: m.id,
    name: m.name,
    meta: contextLabel ?? undefined,
    icon: 'Model',
    badges: (
      <>
        {isSubscription ? <Chip tone="info">OAuth subscription</Chip> : null}
        <Chip tone={metadata.tone}>{metadata.label}</Chip>
      </>
    ),
  };
}

export function ModelsTab() {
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
      // Force re-discovery of connected OAuth subscription accounts (Copilot/OpenAI),
      // bypassing the query-time TTL, so the Sync button always refreshes their models.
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
    onSuccess: () => utils.modelRouter.queryModels.invalidate(),
  });
  const updateModel = trpc.modelRouter.updateModel.useMutation({
    onSuccess: () => utils.modelRouter.queryModels.invalidate(),
  });
  const deleteModel = trpc.modelRouter.deleteModel.useMutation({
    onSuccess: () => {
      setPendingDelete(null);
      setPricingModelId(null);
      void utils.modelRouter.queryModels.invalidate();
      void utils.agentRouter.queryAgents.invalidate();
      void utils.userSettingsRouter.queryUserSettings.invalidate();
    },
  });
  const [pendingDelete, setPendingDelete] = useState<ModelListItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [providerId, setProviderId] = useState('');
  const [modelName, setModelName] = useState('');
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const [lastSyncSynced, setLastSyncSynced] = useState<number | null>(null);
  const [lastSyncFailedCount, setLastSyncFailedCount] = useState<number | null>(null);
  const [pricingModelId, setPricingModelId] = useState<string | null>(null);
  const [pricingDraft, setPricingDraft] = useState({ input: '', output: '', cachedInput: '' });

  useEffect(() => {
    if (!userSettings.data?.lastModelsSyncAt) return;
    setLastSyncAt(new Date(userSettings.data.lastModelsSyncAt));
    setLastSyncSynced(userSettings.data.lastModelsSyncedCount ?? 0);
    setLastSyncFailedCount(userSettings.data.lastModelsSyncFailedCount ?? 0);
  }, [userSettings.data?.lastModelsSyncAt, userSettings.data?.lastModelsSyncedCount, userSettings.data?.lastModelsSyncFailedCount]);

  const availableProviders = providers.data ?? [];
  const selectedProviderId = providerId || availableProviders[0]?.id || '';
  const canCreate = Boolean(selectedProviderId && modelName.trim() && !createModel.isPending);
  const hasModelQueryError = models.isError || providers.isError;
  const modelGroups = useMemo<ModelGroup[]>(() => {
    const providerOrder = new Map(availableProviders.map((provider, index) => [provider.id, index]));
    const fallbackProviderOrder = Number.MAX_SAFE_INTEGER;
    const rawModels = (models.data ?? []) as unknown as ModelListItem[];
    const sortedModels = rawModels
      .map((model, index) => ({ index, model }))
      .sort((left, right) => {
        const leftProviderOrder = providerOrder.get(left.model.provider?.id ?? '') ?? fallbackProviderOrder;
        const rightProviderOrder = providerOrder.get(right.model.provider?.id ?? '') ?? fallbackProviderOrder;
        if (leftProviderOrder !== rightProviderOrder) return leftProviderOrder - rightProviderOrder;

        const providerNameComparison = providerDisplayName(left.model.provider?.name).localeCompare(
          providerDisplayName(right.model.provider?.name),
          undefined,
          {
            sensitivity: 'base',
          },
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
  }, [availableProviders, models.data]);

  const modelSections = useMemo((): ConsoleCatalogGridSection[] => {
    return modelGroups.map((group) => ({
      title: `${group.providerName} (${group.models.length})`,
      items: group.models.map(modelToGridItem),
    }));
  }, [modelGroups]);

  const saveModel = async () => {
    try {
      await createModel.mutateAsync({ providerId: selectedProviderId, name: modelName.trim() });
      setModelName('');
    } catch {
      // Mutation state renders the recovery message below.
    }
  };

  const selectedPricingModel = ((models.data ?? []) as unknown as ModelListItem[]).find((model) => model.id === pricingModelId) ?? null;
  const selectPricingModel = (id: string) => {
    const model = ((models.data ?? []) as unknown as ModelListItem[]).find((candidate) => candidate.id === id);
    if (!model) {
      setPricingModelId(null);
      return;
    }
    setPricingModelId(id);
    setEditName(model.name);
    setEditError(null);
    updateModel.reset();
    setPricingDraft({
      input: model.pricePerMTokensIn?.toString() ?? '',
      output: model.pricePerMTokensOut?.toString() ?? '',
      cachedInput: model.pricePerMTokensCachedIn?.toString() ?? '',
    });
  };
  const parsePrice = (value: string) => (value.trim() === '' ? null : Number(value));
  const pricingValues = [pricingDraft.input, pricingDraft.output, pricingDraft.cachedInput].map(parsePrice);
  const pricingValid = pricingValues.every((value) => value == null || (Number.isFinite(value) && value >= 0));
  const savePricing = async () => {
    if (!selectedPricingModel || !pricingValid) return;
    if (!editName.trim()) {
      setEditError(uiText('console.the.model.name.cannot.be.empty.3a87a7'));
      return;
    }
    setEditError(null);
    try {
      await updateModel.mutateAsync({
        id: selectedPricingModel.id,
        name: editName.trim(),
        ...(selectedPricingModel.provider?.billingMode === 'metered'
          ? {
              pricePerMTokensIn: pricingValues[0],
              pricePerMTokensOut: pricingValues[1],
              pricePerMTokensCachedIn: pricingValues[2],
            }
          : {}),
      });
      setPricingModelId(null);
      void utils.agentRouter.queryAgents.invalidate();
    } catch {
      /* Mutation state keeps the editor open with a retryable error. */
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>{uiText('console.available.models.2751d3')}</div>
          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
            {uiText('components.syncs.configured.providers.and.connected.oauth.accounts.including.chatgpt.3c7161')}
            {lastSyncAt ? (
              <>
                {' '}
                {formatLastSyncLabel(lastSyncAt)}
                {lastSyncSynced != null ? ` · ${formatSyncSummary(lastSyncSynced, lastSyncFailedCount ?? 0)}` : null}
              </>
            ) : null}
          </div>
        </div>
        <Button variant="default" size="sm" onClick={() => syncAll.mutate()} disabled={syncAll.isPending} leftIcon={<Icon name="Refresh" size="sm" />}>
          {syncAll.isPending ? uiText('components.syncing.b2c304') : uiText('components.sync.e32f49')}
        </Button>
      </div>

      <div style={addModelGridStyle}>
        <label style={fieldLabelStyle}>
          <span style={fieldLabelTextStyle}>Provider</span>
          <select value={selectedProviderId} onChange={(e) => setProviderId(e.target.value)} disabled={availableProviders.length === 0} style={inputStyle}>
            {availableProviders.length === 0 ? <option value="">{uiText('console.no.configured.providers.adfe54')}</option> : null}
            {availableProviders.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {providerDisplayName(provider.name)}
              </option>
            ))}
          </select>
        </label>
        <label style={fieldLabelStyle}>
          <span style={fieldLabelTextStyle}>{uiText('console.model.b3a01b')}</span>
          <input
            placeholder={uiText('console.model.gpt.4o.llama3.2.my.model.1a2501')}
            value={modelName}
            onChange={(e) => setModelName(e.target.value)}
            style={inputStyle}
          />
        </label>
        <Button
          variant="primary"
          size="sm"
          disabled={!canCreate}
          onClick={() => void saveModel()}
          leftIcon={<Icon name="Plus" size="sm" />}
          style={{ justifySelf: 'stretch', minWidth: 0, width: '100%' }}
        >
          {createModel.isPending ? uiText('components.adding.b32472') : uiText('console.add.model.069e90')}
        </Button>
      </div>

      {models.isLoading || providers.isLoading ? <InlineStatus compact>{uiText('console.loading.configured.models.and.providers.15aaf8')}</InlineStatus> : null}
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
      {createModel.isError ? (
        <InlineStatus tone="error" compact>
          {uiText('console.could.not.add.the.model.e99e6e')} {createModel.error?.message ?? uiText('console.check.the.selected.provider.and.model.name.42f599')}
        </InlineStatus>
      ) : createModel.isSuccess ? (
        <InlineStatus tone="success" compact>
          {uiText('console.model.added.the.list.will.refresh.with.the.linked.61e108')}
        </InlineStatus>
      ) : null}

      <ConsoleCatalogGrid
        sections={modelSections}
        emptyTitle={uiText('console.no.configured.models.bfb8d7')}
        emptyDescription={uiText('console.configure.a.provider.and.sync.available.models.or.add.c62baf')}
        searchPlaceholder={uiText('console.search.models.6297a8')}
        ariaLabel={uiText('console.available.models.2751d3')}
        onItemClick={selectPricingModel}
        selectedId={pricingModelId}
      />
      {selectedPricingModel ? (
        <div style={addModelGridStyle}>
          <div style={{ gridColumn: '1 / -1', fontSize: 12, fontWeight: 600 }}>
            {uiText('console.edit.model.f12ef3')} {selectedPricingModel.name}
          </div>
          <label style={{ ...fieldLabelStyle, gridColumn: '1 / -1' }}>
            <span style={fieldLabelTextStyle}>{uiText('console.model.name.077fcb')}</span>
            <input
              value={editName}
              onChange={(event) => setEditName(event.target.value)}
              aria-required="true"
              aria-invalid={Boolean(editError)}
              style={inputStyle}
            />
            <span style={fieldLabelTextStyle}>{uiText('console.name.sent.to.the.provider.on.future.runs.id.511995')}</span>
          </label>
          {selectedPricingModel.provider?.billingMode === 'metered' ? (
            <div style={{ gridColumn: '1 / -1' }}>{uiText('console.price.per.million.tokens.123728')}</div>
          ) : null}
          {selectedPricingModel.provider?.billingMode === 'metered'
            ? (
                [
                  [uiText('components.input.73f831'), 'input'],
                  [uiText('components.output.70db5e'), 'output'],
                  [uiText('console.cached.input.1ca218'), 'cachedInput'],
                ] as const
              ).map(([label, field]) => (
                <label key={field} style={fieldLabelStyle}>
                  <span style={fieldLabelTextStyle}>{label}</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={pricingDraft[field]}
                    onChange={(event) => setPricingDraft((current) => ({ ...current, [field]: event.target.value }))}
                    placeholder={uiText('console.unknown.11ab62')}
                    style={inputStyle}
                  />
                </label>
              ))
            : null}
          <Button variant="primary" size="sm" disabled={!pricingValid || updateModel.isPending} onClick={() => void savePricing()}>
            {updateModel.isPending ? uiText('console.saving.model.38427c') : uiText('console.save.model.0f5f23')}
          </Button>
          <Button variant="ghost" size="sm" disabled={updateModel.isPending || deleteModel.isPending} onClick={() => setPricingModelId(null)}>
            {uiText('console.cancel.editing.f62a5f')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={updateModel.isPending || deleteModel.isPending}
            onClick={() => {
              deleteModel.reset();
              setPendingDelete(selectedPricingModel);
            }}
          >
            {uiText('console.delete.model.fb0d01')}
          </Button>
          {editError ? <InlineStatus tone="error">{editError}</InlineStatus> : null}
          {updateModel.isError ? <InlineStatus tone="error">{updateModel.error.message}</InlineStatus> : null}
        </div>
      ) : null}
    </div>
  );
}

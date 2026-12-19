import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import {
  billingCategoryChipTone,
  billingCategoryLabel,
  formatQuotaMetricValue,
  formatUsd,
  sourceDisplayName,
  type UsageSubscriptionItem,
  type UsageSubscriptionPresetItem,
  type UsageSubscriptionSuggestionItem,
} from '../usageFormatters';
import styles from './UsageModals.module.css';

export interface SubscriptionsManagerViewProps {
  onCreateNew: (presetId?: string | null, suggestion?: UsageSubscriptionSuggestionItem | null) => void;
  onEdit: (subscription: UsageSubscriptionItem) => void;
  onChanged?: () => void;
}

const EXTERNAL_COLLECTOR_SOURCES = ['claude', 'cursor', 'kiro', 'antigravity', 'codex', 'opencode', 'kilo', 'gemini-cli', 'zed', 'free-auto'] as const;
const LIVE_QUOTA_PROBES = ['openrouter', 'antigravity', 'cursor', 'kiro', 'http-ratelimit'] as const;

const PRESET_CATEGORIES: readonly { key: UsageSubscriptionPresetItem['category']; labelKey: string }[] = [
  { key: 'enterprise', labelKey: 'usage.subs.presetGroupEnterprise' },
  { key: 'personal_subscription', labelKey: 'usage.subs.presetGroupPersonal' },
  { key: 'api_budget', labelKey: 'usage.subs.presetGroupApi' },
];

function quotaWindowLabel(window: UsageSubscriptionItem['quotaWindow']): string {
  switch (window) {
    case 'daily':
      return uiText('usage.subs.windowDaily');
    case 'weekly':
      return uiText('usage.subs.windowWeekly');
    case 'rolling_5h':
      return uiText('usage.subs.windowRolling5h');
    default:
      return uiText('usage.subs.windowMonthly');
  }
}

function quotaUnitForType(limitType: UsageSubscriptionItem['quotaLimitType']): string | null {
  switch (limitType) {
    case 'usd_equiv':
      return 'USD';
    case 'tokens':
      return 'tokens';
    case 'credits':
      return 'credits';
    case 'requests':
      return 'requests';
    default:
      return null;
  }
}

function detectedFromLabel(kind: UsageSubscriptionSuggestionItem['detectedFrom']): string {
  switch (kind) {
    case 'oauth':
      return uiText('usage.subs.detectedOAuth');
    case 'acp':
      return uiText('usage.subs.detectedAcp');
    case 'provider':
      return uiText('usage.subs.detectedProvider');
    default:
      return uiText('usage.subs.detectedExternal');
  }
}

function quotaProbeLabel(probe: string): string {
  if (probe === 'http-ratelimit') return uiText('usage.collectors.probeHttpRateLimit');
  return sourceDisplayName(probe);
}

function formatPresetPriceSummary(preset: UsageSubscriptionPresetItem): string {
  if (preset.companyFunded) {
    if (preset.defaultSeatMonthlyCostUsd != null && preset.defaultSeatMonthlyCostUsd > 0) {
      return uiText('usage.subs.presetCompanySeat', { amount: formatUsd(preset.defaultSeatMonthlyCostUsd) });
    }
    return uiText('usage.subs.companyFundedPrice');
  }
  if (preset.category === 'api_budget') {
    if (preset.defaultQuotaLimitValue != null) {
      return uiText('usage.subs.presetBudget', { amount: formatUsd(preset.defaultQuotaLimitValue) });
    }
    return uiText('usage.subs.payAsYouGo');
  }
  if (preset.defaultMonthlyPriceUsd <= 0) {
    return uiText('usage.subs.freePrice');
  }
  return uiText('usage.subs.monthlyPrice', { amount: formatUsd(preset.defaultMonthlyPriceUsd) });
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return uiText('usage.subs.actionFailed');
}

function SuggestionsSection({
  suggestions,
  onCreateNew,
}: {
  suggestions: readonly UsageSubscriptionSuggestionItem[];
  onCreateNew: (presetId?: string | null, suggestion?: UsageSubscriptionSuggestionItem | null) => void;
}) {
  if (suggestions.length === 0) return null;

  return (
    <Card title={uiText('usage.subs.suggestionsTitle')} subtitle={uiText('usage.subs.suggestionsSubtitle')} pad={false}>
      <div className={styles.list}>
        {suggestions.map((suggestion) => {
          const rowKey = `${suggestion.providerKey}:${suggestion.presetId ?? ''}:${suggestion.linkedProviderId ?? ''}:${suggestion.linkedAcpProviderId ?? ''}`;
          return (
            <div key={rowKey} className={styles.row}>
              <div className={styles.rowMain}>
                <div className={styles.rowTitleLine}>
                  <Text as="strong" size={13} weight={600}>
                    {suggestion.name}
                  </Text>
                  <Chip tone={billingCategoryChipTone(suggestion.planTier)}>{billingCategoryLabel(suggestion.planTier)}</Chip>
                  <Chip tone="default">{detectedFromLabel(suggestion.detectedFrom)}</Chip>
                </div>
                <div className={styles.rowMetaLine}>
                  <span>{suggestion.reason}</span>
                  {suggestion.externalSources.length > 0 ? <span>· {suggestion.externalSources.map((src) => sourceDisplayName(src)).join(', ')}</span> : null}
                </div>
              </div>
              <div className={styles.rowActions}>
                <Button size="sm" variant="primary" onClick={() => onCreateNew(suggestion.presetId, suggestion)}>
                  {uiText('usage.subs.configure')}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function SubscriptionPricingBadge({ subscription }: { subscription: UsageSubscriptionItem }) {
  if (subscription.companyFunded) {
    return (
      <>
        <span className={styles.companyBadge}>{uiText('usage.subs.companyFundedPrice')}</span>
        {subscription.seatMonthlyCostUsd != null && subscription.seatMonthlyCostUsd > 0 ? (
          <Chip tone="default">{uiText('usage.subs.seatCostBadge', { amount: formatUsd(subscription.seatMonthlyCostUsd) })}</Chip>
        ) : null}
      </>
    );
  }
  if (subscription.planTier === 'free') {
    return <span className={styles.priceBadge}>{uiText('usage.subs.freePrice')}</span>;
  }
  if (subscription.planTier === 'metered' && subscription.monthlyPriceUsd <= 0) {
    return <span className={styles.priceBadge}>{uiText('usage.subs.payAsYouGo')}</span>;
  }
  return (
    <span className={styles.priceBadge}>
      {uiText('usage.subs.monthlyPrice', { amount: formatUsd(subscription.monthlyPriceUsd) })}
      {subscription.billingPeriod === 'annual' ? ` (${uiText('usage.subs.periodAnnual')})` : ''}
    </span>
  );
}

function ConfiguredSubscriptionsSection({
  subscriptions,
  togglingId,
  onCreateNew,
  onEdit,
  onToggleActive,
  onRequestDelete,
}: {
  subscriptions: readonly UsageSubscriptionItem[];
  togglingId: string | null;
  onCreateNew: (presetId?: string | null, suggestion?: UsageSubscriptionSuggestionItem | null) => void;
  onEdit: (subscription: UsageSubscriptionItem) => void;
  onToggleActive: (subscription: UsageSubscriptionItem, nextActive: boolean) => void;
  onRequestDelete: (subscription: UsageSubscriptionItem) => void;
}) {
  return (
    <Card
      title={uiText('usage.subs.configuredTitle')}
      subtitle={uiText('usage.subs.configuredSubtitle', { count: subscriptions.length })}
      right={
        <Button size="sm" variant="primary" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => onCreateNew(null, null)}>
          {uiText('usage.subs.addPlan')}
        </Button>
      }
      pad={subscriptions.length === 0}
    >
      {subscriptions.length === 0 ? (
        <EmptyState icon="Dollar" title={uiText('usage.subs.emptyTitle')} description={uiText('usage.subs.emptyDescription')} density="inline" />
      ) : (
        <div className={styles.list}>
          {subscriptions.map((sub) => {
            const quotaUnit = quotaUnitForType(sub.quotaLimitType);
            const hasQuota = sub.quotaLimitType !== 'none' && sub.quotaLimitValue != null && sub.quotaLimitValue > 0;
            return (
              <div key={sub.id} className={sub.active ? styles.row : `${styles.row} ${styles.rowInactive}`}>
                <div className={styles.rowMain}>
                  <div className={styles.rowTitleLine}>
                    <Text as="strong" size={13} weight={600}>
                      {sub.name}
                    </Text>
                    <Chip tone={billingCategoryChipTone(sub.planTier)}>{billingCategoryLabel(sub.planTier)}</Chip>
                    {sub.liveQuotaEnabled ? <Chip tone="ok">{uiText('usage.subs.liveQuotaBadge')}</Chip> : null}
                    {!sub.active ? <Chip tone="default">{uiText('usage.subs.inactiveBadge')}</Chip> : null}
                  </div>
                  <div className={styles.rowMetaLine}>
                    <SubscriptionPricingBadge subscription={sub} />
                    {hasQuota && sub.quotaLimitValue != null ? (
                      <Chip tone="default">
                        {uiText('usage.subs.quotaBadge', {
                          limit: formatQuotaMetricValue(sub.quotaLimitValue, quotaUnit),
                          window: quotaWindowLabel(sub.quotaWindow),
                        })}
                      </Chip>
                    ) : null}
                    {sub.externalSources.length > 0 ? <span>{sub.externalSources.map((src) => sourceDisplayName(src)).join(', ')}</span> : null}
                  </div>
                </div>
                <div className={styles.rowActions}>
                  <Toggle
                    on={sub.active}
                    disabled={togglingId === sub.id}
                    ariaLabel={uiText('usage.subs.toggleActiveAria', { name: sub.name })}
                    onChange={(next) => onToggleActive(sub, next)}
                  />
                  <Button size="sm" variant="ghost" onClick={() => onEdit(sub)}>
                    {uiText('usage.subs.edit')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => onRequestDelete(sub)}>
                    {uiText('usage.subs.delete')}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function PresetGallerySection({
  presets,
  onCreateNew,
}: {
  presets: readonly UsageSubscriptionPresetItem[];
  onCreateNew: (presetId?: string | null, suggestion?: UsageSubscriptionSuggestionItem | null) => void;
}) {
  if (presets.length === 0) return null;

  return (
    <Card title={uiText('usage.subs.presetsTitle')} subtitle={uiText('usage.subs.presetsSubtitle')}>
      <Stack gap={16}>
        {PRESET_CATEGORIES.map(({ key, labelKey }) => {
          const items = presets.filter((preset) => preset.category === key);
          if (items.length === 0) return null;
          return (
            <div key={key} className={styles.presetGroup}>
              <div className={styles.presetGroupTitle}>{uiText(labelKey)}</div>
              <div className={styles.presetGrid}>
                {items.map((preset) => (
                  <button key={preset.id} type="button" className={styles.presetTile} onClick={() => onCreateNew(preset.id, null)}>
                    <div className={styles.presetTileHeader}>
                      <span className={styles.presetTileName}>{preset.name}</span>
                      {preset.supportsLiveQuota ? <Chip tone="ok">{uiText('usage.subs.liveShort')}</Chip> : null}
                    </div>
                    <span className={styles.presetTilePrice}>{formatPresetPriceSummary(preset)}</span>
                    <span className={styles.presetTileDesc}>{preset.description}</span>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </Stack>
    </Card>
  );
}

function CollectorSettingsSection({
  externalSyncEnabled,
  enabledSources,
  liveQuotasEnabled,
  enabledQuotaProbes,
  isSaving,
  errorMessage,
  onToggleMasterExternal,
  onToggleMasterLiveQuotas,
  onToggleSource,
  onToggleProbe,
}: {
  externalSyncEnabled: boolean;
  enabledSources: Record<string, boolean>;
  liveQuotasEnabled: boolean;
  enabledQuotaProbes: Record<string, boolean>;
  isSaving: boolean;
  errorMessage: string | null;
  onToggleMasterExternal: (next: boolean) => void;
  onToggleMasterLiveQuotas: (next: boolean) => void;
  onToggleSource: (source: string, next: boolean) => void;
  onToggleProbe: (probe: string, next: boolean) => void;
}) {
  return (
    <Card title={uiText('usage.collectors.title')} subtitle={uiText('usage.collectors.subtitle')}>
      <Stack gap={16}>
        <InlineStatus tone="info" compact>
          {uiText('usage.collectors.privacyNotice')}
        </InlineStatus>

        {errorMessage ? (
          <InlineStatus tone="error" compact>
            {errorMessage}
          </InlineStatus>
        ) : null}

        <Stack gap={12}>
          <Toggle
            on={externalSyncEnabled}
            disabled={isSaving}
            label={uiText('usage.collectors.masterExternalLabel')}
            helpText={uiText('usage.collectors.masterExternalHint')}
            onChange={onToggleMasterExternal}
          />
          <div className={styles.collectorSection}>
            <div className={styles.collectorHeading}>{uiText('usage.collectors.sourcesHeading')}</div>
            <div className={styles.collectorGrid}>
              {EXTERNAL_COLLECTOR_SOURCES.map((source) => {
                const checked = enabledSources[source] !== false;
                const disabled = !externalSyncEnabled || isSaving;
                return (
                  <div key={source} className={disabled ? `${styles.collectorItem} ${styles.collectorItemDisabled}` : styles.collectorItem}>
                    <label className={styles.collectorCheckboxLabel}>
                      <input
                        type="checkbox"
                        className={styles.checkbox}
                        checked={checked}
                        disabled={disabled}
                        onChange={(event) => onToggleSource(source, event.target.checked)}
                      />
                      <span>{sourceDisplayName(source)}</span>
                    </label>
                  </div>
                );
              })}
            </div>
          </div>
        </Stack>

        <Stack gap={12}>
          <Toggle
            on={liveQuotasEnabled}
            disabled={isSaving}
            label={uiText('usage.collectors.masterLiveQuotasLabel')}
            helpText={uiText('usage.collectors.masterLiveQuotasHint')}
            onChange={onToggleMasterLiveQuotas}
          />
          <div className={styles.collectorSection}>
            <div className={styles.collectorHeading}>{uiText('usage.collectors.probesHeading')}</div>
            <div className={styles.collectorGrid}>
              {LIVE_QUOTA_PROBES.map((probe) => {
                const checked = enabledQuotaProbes[probe] !== false;
                const disabled = !liveQuotasEnabled || isSaving;
                return (
                  <div key={probe} className={disabled ? `${styles.collectorItem} ${styles.collectorItemDisabled}` : styles.collectorItem}>
                    <label className={styles.collectorCheckboxLabel}>
                      <input
                        type="checkbox"
                        className={styles.checkbox}
                        checked={checked}
                        disabled={disabled}
                        onChange={(event) => onToggleProbe(probe, event.target.checked)}
                      />
                      <span>{quotaProbeLabel(probe)}</span>
                    </label>
                  </div>
                );
              })}
            </div>
          </div>
        </Stack>
      </Stack>
    </Card>
  );
}

function CollectorSettingsPanel({
  isError,
  collectorSettings,
  isSaving,
  errorMessage,
  onRetry,
  onUpdate,
}: {
  isError: boolean;
  collectorSettings:
    | {
        externalSyncEnabled: boolean;
        enabledSources: Record<string, boolean>;
        liveQuotasEnabled: boolean;
        enabledQuotaProbes: Record<string, boolean>;
      }
    | undefined;
  isSaving: boolean;
  errorMessage: string | null;
  onRetry: () => void;
  onUpdate: (patch: {
    externalSyncEnabled?: boolean;
    enabledSources?: Record<string, boolean>;
    liveQuotasEnabled?: boolean;
    enabledQuotaProbes?: Record<string, boolean>;
  }) => void;
}) {
  if (isError) {
    return (
      <InlineStatus tone="error">
        <Inline gap={8}>
          <span>{uiText('usage.subs.loadError')}</span>
          <Button size="sm" variant="ghost" onClick={onRetry}>
            {uiText('usage.subs.retry')}
          </Button>
        </Inline>
      </InlineStatus>
    );
  }
  if (!collectorSettings) return null;
  return (
    <CollectorSettingsSection
      externalSyncEnabled={collectorSettings.externalSyncEnabled}
      enabledSources={collectorSettings.enabledSources}
      liveQuotasEnabled={collectorSettings.liveQuotasEnabled}
      enabledQuotaProbes={collectorSettings.enabledQuotaProbes}
      isSaving={isSaving}
      errorMessage={errorMessage}
      onToggleMasterExternal={(next) => onUpdate({ externalSyncEnabled: next })}
      onToggleMasterLiveQuotas={(next) => onUpdate({ liveQuotasEnabled: next })}
      onToggleSource={(source, next) => onUpdate({ enabledSources: { ...collectorSettings.enabledSources, [source]: next } })}
      onToggleProbe={(probe, next) => onUpdate({ enabledQuotaProbes: { ...collectorSettings.enabledQuotaProbes, [probe]: next } })}
    />
  );
}

export function SubscriptionsManagerView({ onCreateNew, onEdit, onChanged }: SubscriptionsManagerViewProps) {
  const utils = trpc.useUtils();
  const subsQuery = trpc.usageRouter.listSubscriptions.useQuery();
  const settingsQuery = trpc.usageRouter.getCollectorSettings.useQuery();
  const upsertMutation = trpc.usageRouter.upsertSubscription.useMutation();
  const deleteMutation = trpc.usageRouter.deleteSubscription.useMutation();
  const updateSettingsMutation = trpc.usageRouter.updateCollectorSettings.useMutation();

  const [pendingDelete, setPendingDelete] = useState<UsageSubscriptionItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const invalidateUsageQueries = async () => {
    await Promise.all([
      utils.usageRouter.listSubscriptions.invalidate(),
      utils.usageRouter.getCollectorSettings.invalidate(),
      utils.usageRouter.getDashboard.invalidate(),
      utils.usageRouter.getQuotas.invalidate(),
    ]);
    onChanged?.();
  };

  const handleToggleActive = async (subscription: UsageSubscriptionItem, nextActive: boolean) => {
    setActionError(null);
    setTogglingId(subscription.id);
    try {
      await upsertMutation.mutateAsync({ id: subscription.id, active: nextActive, syncProviderBillingMode: false });
      await invalidateUsageQueries();
    } catch (error) {
      setActionError(formatErrorMessage(error));
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleteError(null);
    try {
      await deleteMutation.mutateAsync({ id: pendingDelete.id });
      setPendingDelete(null);
      await invalidateUsageQueries();
    } catch (error) {
      setDeleteError(formatErrorMessage(error));
    }
  };

  const updateSettings = async (patch: Parameters<typeof updateSettingsMutation.mutateAsync>[0]) => {
    setSettingsError(null);
    try {
      await updateSettingsMutation.mutateAsync(patch);
      await invalidateUsageQueries();
    } catch (error) {
      setSettingsError(formatErrorMessage(error));
    }
  };

  if (subsQuery.isLoading || settingsQuery.isLoading) {
    return <InlineStatus compact>{uiText('usage.subs.loading')}</InlineStatus>;
  }

  if (subsQuery.isError) {
    return (
      <InlineStatus tone="error">
        <Inline gap={8}>
          <span>{uiText('usage.subs.loadError')}</span>
          <Button size="sm" variant="ghost" onClick={() => void subsQuery.refetch()}>
            {uiText('usage.subs.retry')}
          </Button>
        </Inline>
      </InlineStatus>
    );
  }

  const subscriptions = subsQuery.data?.subscriptions ?? [];
  const presets = subsQuery.data?.presets ?? [];
  const suggestions = subsQuery.data?.suggestions ?? [];
  const collectorSettings = settingsQuery.data;

  return (
    <Stack gap={16}>
      {actionError ? (
        <InlineStatus tone="error" compact>
          {actionError}
        </InlineStatus>
      ) : null}

      <SuggestionsSection suggestions={suggestions} onCreateNew={onCreateNew} />

      <ConfiguredSubscriptionsSection
        subscriptions={subscriptions}
        togglingId={togglingId}
        onCreateNew={onCreateNew}
        onEdit={onEdit}
        onToggleActive={(sub, next) => void handleToggleActive(sub, next)}
        onRequestDelete={(sub) => {
          setDeleteError(null);
          setPendingDelete(sub);
        }}
      />

      <PresetGallerySection presets={presets} onCreateNew={onCreateNew} />

      <CollectorSettingsPanel
        isError={settingsQuery.isError}
        collectorSettings={collectorSettings}
        isSaving={updateSettingsMutation.isPending}
        errorMessage={settingsError}
        onRetry={() => void settingsQuery.refetch()}
        onUpdate={(patch) => void updateSettings(patch)}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title={uiText('usage.subs.deleteTitle')}
        message={uiText('usage.subs.deleteMessage', { name: pendingDelete?.name ?? '' })}
        confirmLabel={uiText('usage.subs.deleteConfirm')}
        variant="danger"
        isPending={deleteMutation.isPending}
        errorMessage={deleteError}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          setDeleteError(null);
          setPendingDelete(null);
        }}
      />
    </Stack>
  );
}

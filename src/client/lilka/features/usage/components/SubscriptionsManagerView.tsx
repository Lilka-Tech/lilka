import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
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
import { isActiveSubscriptionPlan } from '../hooks/useUsageDashboardState';
import {
  billingCategoryLabel,
  formatQuotaMetricValue,
  formatRelativeAge,
  formatResetCountdown,
  formatUsd,
  sourceDisplayName,
  type UsageConfiguredQuotaCard,
  type UsageDashboardData,
  type UsageLiveQuotaCard,
  type UsageSubscriptionItem,
  type UsageSubscriptionPresetItem,
  type UsageSubscriptionSuggestionItem,
} from '../usageFormatters';
import styles from './UsageModals.module.css';

type SubscriptionSavingsRow = UsageDashboardData['savings']['bySubscription'][number];

export interface SubscriptionsManagerViewProps {
  liveQuotas?: UsageLiveQuotaCard[];
  configuredQuotas?: UsageConfiguredQuotaCard[];
  savingsBySubscription?: SubscriptionSavingsRow[];
  onCreateNew: (presetId?: string | null, suggestion?: UsageSubscriptionSuggestionItem | null) => void;
  onEdit: (subscription: UsageSubscriptionItem) => void;
  onOpenAliases?: () => void;
  onChanged?: () => void;
}

interface QuotaBarItem {
  id: string;
  label: string;
  usedPercent: number;
  usedValue: number | null;
  limitValue: number | null;
  unit: string | null;
  resetsAt: string | null;
  alertThresholdPct: number;
}

interface ActiveSubscriptionCardModel {
  key: string;
  subscription: UsageSubscriptionItem | null;
  title: string;
  subtitle: string;
  tierLabel: string;
  status: 'ok' | 'warn' | 'exceeded' | 'stale' | 'rate_limited' | 'unavailable';
  windows: QuotaBarItem[];
  errorDetail: string | null;
  fetchedAtMs: number | null;
  savings: SubscriptionSavingsRow | null;
}

const EXTERNAL_COLLECTOR_SOURCES = ['claude', 'cursor', 'kiro', 'antigravity', 'codex', 'opencode', 'kilo', 'gemini-cli', 'zed', 'free-auto'] as const;
const LIVE_QUOTA_PROBES = ['openrouter', 'antigravity', 'cursor', 'kiro', 'http-ratelimit'] as const;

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

function formatSubscriptionPriceSummary(sub: UsageSubscriptionItem): string {
  if (sub.companyFunded) {
    return sub.seatMonthlyCostUsd != null && sub.seatMonthlyCostUsd > 0
      ? `${uiText('usage.subs.companyFundedPrice')} · ${uiText('usage.subs.seatCostBadge', { amount: formatUsd(sub.seatMonthlyCostUsd) })}`
      : uiText('usage.subs.companyFundedPrice');
  }
  if (sub.planTier === 'free') return uiText('usage.subs.freePrice');
  if (sub.planTier === 'metered' && sub.monthlyPriceUsd <= 0) return uiText('usage.subs.payAsYouGo');
  const base = uiText('usage.subs.monthlyPrice', { amount: formatUsd(sub.monthlyPriceUsd) });
  return sub.billingPeriod === 'annual' ? `${base} (${uiText('usage.subs.periodAnnual')})` : base;
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return uiText('usage.subs.actionFailed');
}

function buildConfiguredBar(cfg: UsageConfiguredQuotaCard): QuotaBarItem {
  return {
    id: `cfg-${cfg.subscriptionId}-${cfg.quotaWindow}`,
    label: quotaWindowLabel(cfg.quotaWindow),
    usedPercent: cfg.usedPercent,
    usedValue: cfg.usedValue,
    limitValue: cfg.limitValue,
    unit: cfg.unit,
    resetsAt: cfg.resetsAt,
    alertThresholdPct: cfg.alertThresholdPct,
  };
}

function mapLiveWindows(live: UsageLiveQuotaCard, alertThresholdPct: number): QuotaBarItem[] {
  return live.windows.map((win) => ({
    id: `live-${live.provider}-${win.group}-${win.shortLabel}`,
    label: win.label,
    usedPercent: win.usedPercent,
    usedValue: win.usedValue ?? null,
    limitValue: win.limitValue ?? null,
    unit: win.unit ?? null,
    resetsAt: win.resetsAt,
    alertThresholdPct,
  }));
}

function resolveCardStatus(
  windows: readonly QuotaBarItem[],
  configuredStatus?: UsageConfiguredQuotaCard['status'],
  liveStatus?: UsageLiveQuotaCard['status'],
): ActiveSubscriptionCardModel['status'] {
  if (configuredStatus && configuredStatus !== 'ok') return configuredStatus;
  if (liveStatus && liveStatus !== 'ok') return liveStatus;
  for (const win of windows) {
    if (win.usedPercent >= 100) return 'exceeded';
  }
  for (const win of windows) {
    if (win.usedPercent >= win.alertThresholdPct) return 'warn';
  }
  return 'ok';
}

function buildActiveSubscriptionCards(
  activeSubs: readonly UsageSubscriptionItem[],
  liveQuotas: readonly UsageLiveQuotaCard[],
  configuredQuotas: readonly UsageConfiguredQuotaCard[],
  savingsBySubscription: readonly SubscriptionSavingsRow[],
): ActiveSubscriptionCardModel[] {
  const configuredBySubId = new Map(configuredQuotas.map((item) => [item.subscriptionId, item]));
  const savingsBySubId = new Map(savingsBySubscription.map((item) => [item.subscriptionId, item]));
  const liveBySubId = new Map<string, UsageLiveQuotaCard[]>();
  const unlinkedLives: UsageLiveQuotaCard[] = [];

  for (const live of liveQuotas) {
    if (live.subscriptionId) {
      const existing = liveBySubId.get(live.subscriptionId);
      if (existing) existing.push(live);
      else liveBySubId.set(live.subscriptionId, [live]);
    } else {
      unlinkedLives.push(live);
    }
  }

  const cards: ActiveSubscriptionCardModel[] = [];

  for (const sub of activeSubs) {
    const matchedLives = liveBySubId.get(sub.id) ?? [];
    const matchedCfg = configuredBySubId.get(sub.id);
    const windows: QuotaBarItem[] = [];
    let latestFetch: number | null = null;
    let liveError: string | null = null;
    let liveStatus: UsageLiveQuotaCard['status'] | undefined;

    for (const live of matchedLives) {
      windows.push(...mapLiveWindows(live, sub.alertThresholdPct));
      if (latestFetch == null || live.fetchedAtMs > latestFetch) latestFetch = live.fetchedAtMs;
      if (live.errorDetail && !liveError) liveError = live.errorDetail;
      if (live.status !== 'ok') liveStatus = live.status;
    }

    if (matchedCfg) {
      windows.push(buildConfiguredBar(matchedCfg));
    }

    cards.push({
      key: `sub-${sub.id}`,
      subscription: sub,
      title: sub.name,
      subtitle: formatSubscriptionPriceSummary(sub),
      tierLabel: billingCategoryLabel(sub.companyFunded ? 'enterprise' : sub.planTier),
      status: resolveCardStatus(windows, matchedCfg?.status, liveStatus),
      windows,
      errorDetail: liveError,
      fetchedAtMs: latestFetch,
      savings: savingsBySubId.get(sub.id) ?? null,
    });
  }

  for (const live of unlinkedLives) {
    const windows = mapLiveWindows(live, 80);
    cards.push({
      key: `live-${live.provider}`,
      subscription: null,
      title: live.subscriptionName || sourceDisplayName(live.provider),
      subtitle: live.planLabel ?? uiText('usage.subs.liveQuotaBadge'),
      tierLabel: billingCategoryLabel(live.planTier ?? 'subscription'),
      status: resolveCardStatus(windows, undefined, live.status),
      windows,
      errorDetail: live.errorDetail,
      fetchedAtMs: live.fetchedAtMs,
      savings: null,
    });
  }

  return cards;
}

function progressFillClass(usedPercent: number, alertThresholdPct: number): string {
  if (usedPercent >= 100) return `${styles.quotaFill} ${styles.quotaFillErr}`;
  if (usedPercent >= alertThresholdPct) return `${styles.quotaFill} ${styles.quotaFillWarn}`;
  return styles.quotaFill;
}

function QuotaProgressRow({ cardTitle, win }: { cardTitle: string; win: QuotaBarItem }) {
  const clampedPct = Math.min(100, Math.max(0, win.usedPercent));
  const ariaPct = Math.round(clampedPct);
  const resetText = formatResetCountdown(win.resetsAt);
  const hasValues = win.usedValue != null && win.limitValue != null;

  return (
    <div className={styles.quotaRow}>
      <div className={styles.quotaRowMeta}>
        <span className={styles.quotaRowLabel}>{win.label}</span>
        <span className={styles.quotaRowNumbers}>
          {hasValues ? (
            <span>
              {formatQuotaMetricValue(win.usedValue ?? 0, win.unit)} / {formatQuotaMetricValue(win.limitValue ?? 0, win.unit)}
            </span>
          ) : null}
          <strong className={styles.quotaRowPct}>{Math.round(win.usedPercent)}%</strong>
        </span>
      </div>
      <div
        className={styles.quotaTrack}
        role="progressbar"
        aria-valuenow={ariaPct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${cardTitle} — ${win.label}`}
      >
        <div className={progressFillClass(win.usedPercent, win.alertThresholdPct)} style={{ width: `${clampedPct}%` }} />
      </div>
      {resetText ? <span className={styles.quotaReset}>{resetText}</span> : null}
    </div>
  );
}

function ActiveSubscriptionsSection({
  cards,
  detectedAccounts,
  togglingId,
  onCreateNew,
  onEdit,
  onToggleActive,
  onRequestDelete,
}: {
  cards: readonly ActiveSubscriptionCardModel[];
  detectedAccounts: readonly UsageSubscriptionSuggestionItem[];
  togglingId: string | null;
  onCreateNew: (presetId?: string | null, suggestion?: UsageSubscriptionSuggestionItem | null) => void;
  onEdit: (subscription: UsageSubscriptionItem) => void;
  onToggleActive: (subscription: UsageSubscriptionItem, nextActive: boolean) => void;
  onRequestDelete: (subscription: UsageSubscriptionItem) => void;
}) {
  return (
    <Card
      title={uiText('usage.subs.activeTitle')}
      right={
        <Button size="sm" variant="default" leftIcon={<Icon name="Plus" size="sm" aria-hidden="true" />} onClick={() => onCreateNew(null, null)}>
          {uiText('usage.subs.addPlan')}
        </Button>
      }
    >
      <Stack gap={12}>
        {cards.length === 0 ? (
          <EmptyState icon="Dollar" title={uiText('usage.subs.activeEmptyTitle')} description={uiText('usage.subs.activeEmptyDescription')} density="inline" />
        ) : (
          <div className={styles.activeGrid}>
            {cards.map((card) => {
              const sub = card.subscription;
              const toneClass =
                card.status === 'exceeded'
                  ? `${styles.subCard} ${styles.subCardExceeded}`
                  : card.status === 'warn' || card.status === 'rate_limited'
                    ? `${styles.subCard} ${styles.subCardWarn}`
                    : styles.subCard;

              return (
                <article key={card.key} className={toneClass}>
                  <div className={styles.subCardHeader}>
                    <div className={styles.subCardHeading}>
                      <div className={styles.subCardTitleRow}>
                        <Text as="strong" size={13} weight={600}>
                          {card.title}
                        </Text>
                        <span className={styles.subtleTag}>{card.tierLabel}</span>
                      </div>
                      <span className={styles.subCardMeta}>{card.subtitle}</span>
                    </div>

                    {sub ? (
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
                    ) : null}
                  </div>

                  {card.windows.length > 0 ? (
                    <div className={styles.quotaList}>
                      {card.windows.map((win) => (
                        <QuotaProgressRow key={win.id} cardTitle={card.title} win={win} />
                      ))}
                    </div>
                  ) : card.errorDetail ? (
                    <span className={styles.subCardMuted}>{card.errorDetail}</span>
                  ) : null}

                  {card.savings || card.fetchedAtMs ? (
                    <div className={styles.subCardFooter}>
                      <span>
                        {card.savings
                          ? uiText('usage.quotas.savingsLine', {
                              equiv: formatUsd(card.savings.apiEquivUsd),
                              saved: formatUsd(card.savings.personalSavingsUsd),
                            })
                          : ''}
                      </span>
                      {card.fetchedAtMs ? <span>{formatRelativeAge(card.fetchedAtMs)}</span> : null}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}

        {detectedAccounts.length > 0 ? (
          <div className={styles.detectedBlock}>
            <div className={styles.sectionKicker}>{uiText('usage.subs.detectedHeading')}</div>
            <div className={styles.list}>
              {detectedAccounts.map((suggestion) => {
                const key = `${suggestion.providerKey}:${suggestion.presetId ?? ''}:${suggestion.linkedProviderId ?? ''}:${suggestion.linkedAcpProviderId ?? ''}`;
                return (
                  <div key={key} className={styles.row}>
                    <div className={styles.rowMain}>
                      <div className={styles.rowTitleLine}>
                        <Text as="strong" size={12} weight={600}>
                          {suggestion.name}
                        </Text>
                        <span className={styles.subtleTag}>{detectedFromLabel(suggestion.detectedFrom)}</span>
                      </div>
                      <span className={styles.rowMetaLine}>{suggestion.reason}</span>
                    </div>
                    <div className={styles.rowActions}>
                      <Button size="sm" variant="default" onClick={() => onCreateNew(suggestion.presetId, suggestion)}>
                        {uiText('usage.subs.configure')}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </Stack>
    </Card>
  );
}

function OtherProvidersDisclosure({
  otherSubscriptions,
  meteredSuggestions,
  apiPresets,
  togglingId,
  onCreateNew,
  onEdit,
  onToggleActive,
  onRequestDelete,
}: {
  otherSubscriptions: readonly UsageSubscriptionItem[];
  meteredSuggestions: readonly UsageSubscriptionSuggestionItem[];
  apiPresets: readonly UsageSubscriptionPresetItem[];
  togglingId: string | null;
  onCreateNew: (presetId?: string | null, suggestion?: UsageSubscriptionSuggestionItem | null) => void;
  onEdit: (subscription: UsageSubscriptionItem) => void;
  onToggleActive: (subscription: UsageSubscriptionItem, nextActive: boolean) => void;
  onRequestDelete: (subscription: UsageSubscriptionItem) => void;
}) {
  const totalCount = otherSubscriptions.length + meteredSuggestions.length + apiPresets.length;
  if (totalCount === 0) return null;

  return (
    <details className={styles.disclosureCard}>
      <summary className={styles.disclosureSummary}>
        <span className={styles.disclosureTitle}>{uiText('usage.subs.otherProvidersTitle', { count: totalCount })}</span>
      </summary>

      <div className={styles.disclosureBody}>
        <p className={styles.disclosureHint}>{uiText('usage.subs.otherProvidersHint')}</p>

        <div className={styles.list}>
          {otherSubscriptions.map((sub) => (
            <div key={sub.id} className={sub.active ? styles.row : `${styles.row} ${styles.rowInactive}`}>
              <div className={styles.rowMain}>
                <div className={styles.rowTitleLine}>
                  <Text as="strong" size={12} weight={600}>
                    {sub.name}
                  </Text>
                  <span className={styles.subtleTag}>{billingCategoryLabel(sub.planTier)}</span>
                  {!sub.active ? <span className={styles.subtleTag}>{uiText('usage.subs.inactiveBadge')}</span> : null}
                </div>
                <span className={styles.rowMetaLine}>{formatSubscriptionPriceSummary(sub)}</span>
              </div>
              <div className={styles.rowActions}>
                <Toggle
                  on={sub.active}
                  disabled={togglingId === sub.id}
                  ariaLabel={uiText('usage.subs.toggleActiveAria', { name: sub.name })}
                  onChange={(next) => onToggleActive(sub, next)}
                />
                <Button size="sm" variant="ghost" onClick={() => onEdit(sub)}>
                  {uiText('usage.subs.setLimit')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => onRequestDelete(sub)}>
                  {uiText('usage.subs.delete')}
                </Button>
              </div>
            </div>
          ))}

          {meteredSuggestions.map((suggestion) => {
            const key = `sug-${suggestion.providerKey}:${suggestion.linkedProviderId ?? ''}`;
            return (
              <div key={key} className={styles.row}>
                <div className={styles.rowMain}>
                  <div className={styles.rowTitleLine}>
                    <Text as="strong" size={12} weight={600}>
                      {suggestion.name}
                    </Text>
                    <span className={styles.subtleTag}>{billingCategoryLabel(suggestion.planTier)}</span>
                  </div>
                  <span className={styles.rowMetaLine}>{suggestion.reason}</span>
                </div>
                <div className={styles.rowActions}>
                  <Button size="sm" variant="ghost" onClick={() => onCreateNew(suggestion.presetId, suggestion)}>
                    {uiText('usage.subs.setLimit')}
                  </Button>
                </div>
              </div>
            );
          })}

          {apiPresets.map((preset) => (
            <div key={preset.id} className={styles.row}>
              <div className={styles.rowMain}>
                <div className={styles.rowTitleLine}>
                  <Text as="strong" size={12} weight={600}>
                    {preset.name}
                  </Text>
                  <span className={styles.subtleTag}>{uiText('usage.billing.metered')}</span>
                </div>
                <span className={styles.rowMetaLine}>{preset.description}</span>
              </div>
              <div className={styles.rowActions}>
                <Button size="sm" variant="ghost" onClick={() => onCreateNew(preset.id, null)}>
                  {uiText('usage.subs.setLimit')}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </details>
  );
}

function CollectorSettingsDisclosure({
  isError,
  collectorSettings,
  isSaving,
  errorMessage,
  onRetry,
  onUpdate,
  onOpenAliases,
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
  onOpenAliases?: () => void;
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
    <details className={styles.disclosureCard}>
      <summary className={styles.disclosureSummary}>
        <span className={styles.disclosureTitle}>{uiText('usage.subs.collectorsDisclosure')}</span>
      </summary>

      <div className={styles.disclosureBody}>
        <Stack gap={12}>
          <InlineStatus tone="info" compact>
            {uiText('usage.collectors.privacyNotice')}
          </InlineStatus>

          {errorMessage ? (
            <InlineStatus tone="error" compact>
              {errorMessage}
            </InlineStatus>
          ) : null}

          <Stack gap={10}>
            <Toggle
              on={collectorSettings.externalSyncEnabled}
              disabled={isSaving}
              label={uiText('usage.collectors.masterExternalLabel')}
              helpText={uiText('usage.collectors.masterExternalHint')}
              onChange={(next) => onUpdate({ externalSyncEnabled: next })}
            />
            <div className={styles.collectorGrid}>
              {EXTERNAL_COLLECTOR_SOURCES.map((source) => {
                const checked = collectorSettings.enabledSources[source] !== false;
                const disabled = !collectorSettings.externalSyncEnabled || isSaving;
                return (
                  <div key={source} className={disabled ? `${styles.collectorItem} ${styles.collectorItemDisabled}` : styles.collectorItem}>
                    <label className={styles.collectorCheckboxLabel}>
                      <input
                        type="checkbox"
                        className={styles.checkbox}
                        checked={checked}
                        disabled={disabled}
                        onChange={(event) => onUpdate({ enabledSources: { ...collectorSettings.enabledSources, [source]: event.target.checked } })}
                      />
                      <span>{sourceDisplayName(source)}</span>
                    </label>
                  </div>
                );
              })}
            </div>
          </Stack>

          <Stack gap={10}>
            <Toggle
              on={collectorSettings.liveQuotasEnabled}
              disabled={isSaving}
              label={uiText('usage.collectors.masterLiveQuotasLabel')}
              helpText={uiText('usage.collectors.masterLiveQuotasHint')}
              onChange={(next) => onUpdate({ liveQuotasEnabled: next })}
            />
            <div className={styles.collectorGrid}>
              {LIVE_QUOTA_PROBES.map((probe) => {
                const checked = collectorSettings.enabledQuotaProbes[probe] !== false;
                const disabled = !collectorSettings.liveQuotasEnabled || isSaving;
                return (
                  <div key={probe} className={disabled ? `${styles.collectorItem} ${styles.collectorItemDisabled}` : styles.collectorItem}>
                    <label className={styles.collectorCheckboxLabel}>
                      <input
                        type="checkbox"
                        className={styles.checkbox}
                        checked={checked}
                        disabled={disabled}
                        onChange={(event) => onUpdate({ enabledQuotaProbes: { ...collectorSettings.enabledQuotaProbes, [probe]: event.target.checked } })}
                      />
                      <span>{quotaProbeLabel(probe)}</span>
                    </label>
                  </div>
                );
              })}
            </div>
          </Stack>

          {onOpenAliases ? (
            <div className={styles.disclosureFooterRow}>
              <Button size="sm" variant="ghost" leftIcon={<Icon name="Sliders" size="sm" aria-hidden="true" />} onClick={onOpenAliases}>
                {uiText('usage.actions.aliases')}
              </Button>
            </div>
          ) : null}
        </Stack>
      </div>
    </details>
  );
}

export function SubscriptionsManagerView({
  liveQuotas = [],
  configuredQuotas = [],
  savingsBySubscription = [],
  onCreateNew,
  onEdit,
  onOpenAliases,
  onChanged,
}: SubscriptionsManagerViewProps) {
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

  const subscriptions = useMemo(() => subsQuery.data?.subscriptions ?? [], [subsQuery.data?.subscriptions]);
  const presets = useMemo(() => subsQuery.data?.presets ?? [], [subsQuery.data?.presets]);
  const suggestions = useMemo(() => subsQuery.data?.suggestions ?? [], [subsQuery.data?.suggestions]);

  const { activeCards, detectedAccounts, otherSubscriptions, meteredSuggestions, remainingApiPresets } = useMemo(() => {
    const liveLinkedIds = new Set(liveQuotas.map((item) => item.subscriptionId).filter((id): id is string => Boolean(id)));
    const activeSubs: UsageSubscriptionItem[] = [];
    const otherSubs: UsageSubscriptionItem[] = [];

    for (const sub of subscriptions) {
      if (isActiveSubscriptionPlan(sub, liveLinkedIds)) activeSubs.push(sub);
      else otherSubs.push(sub);
    }

    const activeCardsBuilt = buildActiveSubscriptionCards(activeSubs, liveQuotas, configuredQuotas, savingsBySubscription);

    const detectedSubs: UsageSubscriptionSuggestionItem[] = [];
    const detectedMetered: UsageSubscriptionSuggestionItem[] = [];
    for (const suggestion of suggestions) {
      if (suggestion.planTier === 'subscription' || suggestion.planTier === 'enterprise') {
        detectedSubs.push(suggestion);
      } else {
        detectedMetered.push(suggestion);
      }
    }

    const coveredProviderKeys = new Set([
      ...subscriptions.map((sub) => sub.providerKey.toLowerCase()),
      ...detectedMetered.map((s) => s.providerKey.toLowerCase()),
    ]);
    const apiBudgetPresets = presets.filter((preset) => preset.category === 'api_budget' && !coveredProviderKeys.has(preset.providerKey.toLowerCase()));

    return {
      activeCards: activeCardsBuilt,
      detectedAccounts: detectedSubs,
      otherSubscriptions: otherSubs,
      meteredSuggestions: detectedMetered,
      remainingApiPresets: apiBudgetPresets,
    };
  }, [subscriptions, presets, suggestions, liveQuotas, configuredQuotas, savingsBySubscription]);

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

  return (
    <Stack gap={16}>
      {actionError ? (
        <InlineStatus tone="error" compact>
          {actionError}
        </InlineStatus>
      ) : null}

      <ActiveSubscriptionsSection
        cards={activeCards}
        detectedAccounts={detectedAccounts}
        togglingId={togglingId}
        onCreateNew={onCreateNew}
        onEdit={onEdit}
        onToggleActive={(sub, next) => void handleToggleActive(sub, next)}
        onRequestDelete={(sub) => {
          setDeleteError(null);
          setPendingDelete(sub);
        }}
      />

      <OtherProvidersDisclosure
        otherSubscriptions={otherSubscriptions}
        meteredSuggestions={meteredSuggestions}
        apiPresets={remainingApiPresets}
        togglingId={togglingId}
        onCreateNew={onCreateNew}
        onEdit={onEdit}
        onToggleActive={(sub, next) => void handleToggleActive(sub, next)}
        onRequestDelete={(sub) => {
          setDeleteError(null);
          setPendingDelete(sub);
        }}
      />

      <CollectorSettingsDisclosure
        isError={settingsQuery.isError}
        collectorSettings={settingsQuery.data}
        isSaving={updateSettingsMutation.isPending}
        errorMessage={settingsError}
        onRetry={() => void settingsQuery.refetch()}
        onUpdate={(patch) => void updateSettings(patch)}
        onOpenAliases={onOpenAliases}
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

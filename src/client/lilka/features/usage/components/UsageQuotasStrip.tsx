import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip, type ChipTone } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import styles from '../UsageView.module.css';
import {
  billingCategoryChipTone,
  billingCategoryLabel,
  formatQuotaMetricValue,
  formatRelativeAge,
  formatResetCountdown,
  formatRoiMultiplier,
  formatUsd,
  sourceDisplayName,
  type UsageConfiguredQuotaCard,
  type UsageDashboardData,
  type UsageLiveQuotaCard,
} from '../usageFormatters';

type SubscriptionSavingsRow = UsageDashboardData['savings']['bySubscription'][number];

export interface UsageQuotasStripProps {
  liveQuotas: UsageLiveQuotaCard[];
  configuredQuotas: UsageConfiguredQuotaCard[];
  savingsBySubscription: SubscriptionSavingsRow[];
  hasAnySubscriptions: boolean;
  onConfigureSubscriptions: () => void;
  onEditSubscription?: (subscriptionId: string) => void;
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

type UnifiedStatus = 'ok' | 'stale' | 'rate_limited' | 'unavailable' | 'warn' | 'exceeded';

interface UnifiedQuotaCard {
  key: string;
  subscriptionId: string | null;
  title: string;
  planLabel: string | null;
  planTier: string;
  companyFunded: boolean;
  status: UnifiedStatus;
  windows: QuotaBarItem[];
  errorDetail: string | null;
  fetchedAtMs: number | null;
  projectSharePct: number | null;
  savings: SubscriptionSavingsRow | null;
}

function statusMeta(status: UnifiedStatus): { label: string; tone: ChipTone } {
  switch (status) {
    case 'ok':
      return { label: uiText('usage.quotas.statusOk'), tone: 'ok' };
    case 'stale':
      return { label: uiText('usage.quotas.statusStale'), tone: 'run' };
    case 'rate_limited':
      return { label: uiText('usage.quotas.statusRateLimited'), tone: 'run' };
    case 'warn':
      return { label: uiText('usage.quotas.statusWarn'), tone: 'run' };
    case 'exceeded':
      return { label: uiText('usage.quotas.statusExceeded'), tone: 'err' };
    default:
      return { label: uiText('usage.quotas.statusUnavailable'), tone: 'err' };
  }
}

function resolveLiveWindowStatus(windows: UsageLiveQuotaCard['windows'], alertThresholdPct: number): UnifiedStatus {
  const maxPct = windows.reduce((acc, win) => Math.max(acc, win.usedPercent), 0);
  if (maxPct >= 100) return 'exceeded';
  if (maxPct >= alertThresholdPct) return 'warn';
  return 'ok';
}

function resolveCombinedStatus(live: UsageLiveQuotaCard, configured?: UsageConfiguredQuotaCard): UnifiedStatus {
  if (configured && configured.status !== 'ok') return configured.status;
  if (live.status !== 'ok') return live.status;
  const threshold = configured ? configured.alertThresholdPct : 80;
  return resolveLiveWindowStatus(live.windows, threshold);
}

function buildConfiguredBar(configured: UsageConfiguredQuotaCard): QuotaBarItem {
  return {
    id: `cfg-${configured.subscriptionId}-${configured.quotaWindow}`,
    label: configured.quotaWindow.replace('_', ' '),
    usedPercent: configured.usedPercent,
    usedValue: configured.usedValue,
    limitValue: configured.limitValue,
    unit: configured.unit,
    resetsAt: configured.resetsAt,
    alertThresholdPct: configured.alertThresholdPct,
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

function resolveLiveCardFallback(provider: string, configured?: UsageConfiguredQuotaCard) {
  if (!configured) {
    return {
      title: sourceDisplayName(provider),
      planTier: 'subscription',
      companyFunded: false,
      projectSharePct: null as number | null,
      threshold: 80,
    };
  }
  return {
    title: configured.subscriptionName,
    planTier: configured.planTier,
    companyFunded: configured.companyFunded,
    projectSharePct: configured.projectSharePct,
    threshold: configured.alertThresholdPct,
  };
}

function buildLiveQuotaCard(
  live: UsageLiveQuotaCard,
  configured: UsageConfiguredQuotaCard | undefined,
  includeConfiguredBar: boolean,
  savings: SubscriptionSavingsRow | null,
): UnifiedQuotaCard {
  const fallback = resolveLiveCardFallback(live.provider, configured);
  const windows = mapLiveWindows(live, fallback.threshold);
  if (configured && includeConfiguredBar) {
    windows.push(buildConfiguredBar(configured));
  }

  return {
    key: live.subscriptionId ? `sub-${live.subscriptionId}-${live.provider}` : `live-${live.provider}`,
    subscriptionId: live.subscriptionId,
    title: live.subscriptionName || fallback.title,
    planLabel: live.planLabel,
    planTier: live.planTier ?? fallback.planTier,
    companyFunded: live.companyFunded || fallback.companyFunded,
    status: resolveCombinedStatus(live, configured),
    windows,
    errorDetail: live.errorDetail,
    fetchedAtMs: live.fetchedAtMs,
    projectSharePct: live.projectSharePct ?? fallback.projectSharePct,
    savings,
  };
}

function buildConfiguredQuotaCard(cfg: UsageConfiguredQuotaCard, savings: SubscriptionSavingsRow | null): UnifiedQuotaCard {
  return {
    key: `sub-${cfg.subscriptionId}`,
    subscriptionId: cfg.subscriptionId,
    title: cfg.subscriptionName,
    planLabel: sourceDisplayName(cfg.providerKey),
    planTier: cfg.planTier,
    companyFunded: cfg.companyFunded,
    status: cfg.status,
    windows: [buildConfiguredBar(cfg)],
    errorDetail: null,
    fetchedAtMs: null,
    projectSharePct: cfg.projectSharePct,
    savings,
  };
}

function mapLiveQuotaToCard(
  live: UsageLiveQuotaCard,
  configuredMap: ReadonlyMap<string, UsageConfiguredQuotaCard>,
  savingsMap: ReadonlyMap<string, SubscriptionSavingsRow>,
  consumedIds: Set<string>,
): UnifiedQuotaCard {
  const matchedConfigured = live.subscriptionId ? configuredMap.get(live.subscriptionId) : undefined;
  const includeConfiguredBar = Boolean(matchedConfigured && !consumedIds.has(matchedConfigured.subscriptionId));
  if (matchedConfigured) {
    consumedIds.add(matchedConfigured.subscriptionId);
  }
  const savings = live.subscriptionId ? (savingsMap.get(live.subscriptionId) ?? null) : null;
  return buildLiveQuotaCard(live, matchedConfigured, includeConfiguredBar, savings);
}

function buildUnifiedQuotaCards(
  liveQuotas: UsageLiveQuotaCard[],
  configuredQuotas: UsageConfiguredQuotaCard[],
  savingsBySubscription: SubscriptionSavingsRow[],
): UnifiedQuotaCard[] {
  const configuredMap = new Map(configuredQuotas.map((cfg) => [cfg.subscriptionId, cfg]));
  const savingsMap = new Map(savingsBySubscription.map((row) => [row.subscriptionId, row]));
  const consumedIds = new Set<string>();
  const cards = liveQuotas.map((live) => mapLiveQuotaToCard(live, configuredMap, savingsMap, consumedIds));

  for (const cfg of configuredQuotas) {
    if (!consumedIds.has(cfg.subscriptionId)) {
      cards.push(buildConfiguredQuotaCard(cfg, savingsMap.get(cfg.subscriptionId) ?? null));
    }
  }

  return cards;
}

function progressFillClass(usedPercent: number, alertThresholdPct: number): string {
  if (usedPercent >= 100) return `${styles.quotaProgressFill} ${styles.quotaProgressFillErr}`;
  if (usedPercent >= alertThresholdPct) return `${styles.quotaProgressFill} ${styles.quotaProgressFillWarn}`;
  return `${styles.quotaProgressFill} ${styles.quotaProgressFillOk}`;
}

function quotaCardToneClass(status: UnifiedStatus): string {
  if (status === 'exceeded') return `${styles.quotaCard} ${styles.quotaCardExceeded}`;
  if (status === 'warn' || status === 'rate_limited') return `${styles.quotaCard} ${styles.quotaCardWarn}`;
  return styles.quotaCard;
}

function QuotaWindowBar({ cardTitle, win }: { cardTitle: string; win: QuotaBarItem }) {
  const clampedPct = Math.min(100, Math.max(0, win.usedPercent));
  const ariaPct = Math.round(clampedPct);
  const resetText = formatResetCountdown(win.resetsAt);
  const hasValues = win.usedValue != null && win.limitValue != null;

  return (
    <div className={styles.quotaWindow}>
      <div className={styles.quotaWindowMeta}>
        <span className={styles.quotaWindowLabel}>{win.label}</span>
        <span className={styles.quotaWindowNumbers}>
          {hasValues ? (
            <span>
              {formatQuotaMetricValue(win.usedValue ?? 0, win.unit)} / {formatQuotaMetricValue(win.limitValue ?? 0, win.unit)}
            </span>
          ) : null}
          <span className={styles.quotaWindowPct}>{Math.round(win.usedPercent)}%</span>
        </span>
      </div>
      <div
        className={styles.quotaProgressTrack}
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

function QuotaCardFooter({ card }: { card: UnifiedQuotaCard }) {
  const savings = card.savings;
  const ageText = card.fetchedAtMs ? formatRelativeAge(card.fetchedAtMs) : null;

  if (!savings && !ageText) return null;

  const roi = savings ? formatRoiMultiplier(savings.companyFunded ? savings.corporateRoiMultiplier : savings.personalRoiMultiplier) : null;

  return (
    <div className={styles.quotaFooter}>
      {savings ? (
        <span>
          {uiText('usage.quotas.savingsLine', {
            equiv: formatUsd(savings.apiEquivUsd),
            saved: formatUsd(savings.personalSavingsUsd),
          })}
          {roi ? <span className={styles.quotaSavingsPositive}> ({roi})</span> : null}
        </span>
      ) : (
        <span />
      )}
      {ageText ? <span>{ageText}</span> : null}
    </div>
  );
}

function QuotaCardHeader({ card, onEditSubscription }: { card: UnifiedQuotaCard; onEditSubscription?: (subscriptionId: string) => void }) {
  const editId = card.subscriptionId;
  return (
    <div className={styles.quotaHeader}>
      <div className={styles.quotaHeading}>
        <span className={styles.quotaName}>{card.title}</span>
        {card.planLabel ? <span className={styles.quotaPlanLabel}>{card.planLabel}</span> : null}
      </div>
      {editId && onEditSubscription ? (
        <Button
          size="sm"
          variant="ghost"
          iconOnly
          aria-label={uiText('usage.actions.editPlan')}
          title={uiText('usage.actions.editPlan')}
          onClick={() => onEditSubscription(editId)}
        >
          <Icon name="Pencil" size="sm" />
        </Button>
      ) : null}
    </div>
  );
}

function QuotaCardChips({ card }: { card: UnifiedQuotaCard }) {
  const status = statusMeta(card.status);
  return (
    <div className={styles.quotaChips}>
      <Chip tone={billingCategoryChipTone(card.planTier)}>{billingCategoryLabel(card.planTier)}</Chip>
      {card.companyFunded ? <Chip tone="accent">{uiText('usage.quotas.companyFunded')}</Chip> : null}
      <Chip tone={status.tone}>{status.label}</Chip>
      {card.projectSharePct != null ? <Chip tone="default">{uiText('usage.quotas.projectShare', { pct: Math.round(card.projectSharePct) })}</Chip> : null}
    </div>
  );
}

function QuotaCardItem({ card, onEditSubscription }: { card: UnifiedQuotaCard; onEditSubscription?: (subscriptionId: string) => void }) {
  return (
    <article className={quotaCardToneClass(card.status)}>
      <QuotaCardHeader card={card} onEditSubscription={onEditSubscription} />
      <QuotaCardChips card={card} />

      {card.windows.length > 0 ? (
        <div className={styles.quotaWindows}>
          {card.windows.map((win) => (
            <QuotaWindowBar key={win.id} cardTitle={card.title} win={win} />
          ))}
        </div>
      ) : (
        <span className={styles.quotaNoWindows}>{card.errorDetail ?? uiText('usage.quotas.noWindowData')}</span>
      )}

      <QuotaCardFooter card={card} />
    </article>
  );
}

export function UsageQuotasStrip({
  liveQuotas,
  configuredQuotas,
  savingsBySubscription,
  hasAnySubscriptions,
  onConfigureSubscriptions,
  onEditSubscription,
}: UsageQuotasStripProps) {
  const cards = buildUnifiedQuotaCards(liveQuotas, configuredQuotas, savingsBySubscription);

  if (cards.length === 0) {
    if (hasAnySubscriptions) return null;
    return (
      <div className={styles.quotaEmptyBar}>
        <span className={styles.quotaEmptyMessage}>
          <Icon name="Sparkles" size="sm" />
          <span>{uiText('usage.quotas.emptyPrompt')}</span>
        </span>
        <Button size="sm" variant="ghost" leftIcon={<Icon name="Dollar" size="sm" />} onClick={onConfigureSubscriptions}>
          {uiText('usage.actions.configureSubscriptions')}
        </Button>
      </div>
    );
  }

  return (
    <section className={styles.quotasGrid} aria-label={uiText('usage.quotas.sectionAria')}>
      {cards.map((card) => (
        <QuotaCardItem key={card.key} card={card} onEditSubscription={onEditSubscription} />
      ))}
    </section>
  );
}

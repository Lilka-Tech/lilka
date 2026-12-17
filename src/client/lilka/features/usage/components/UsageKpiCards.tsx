import { t as uiText } from '@/client/lilka/i18n';
import styles from '../UsageView.module.css';
import { formatCompactTokens, formatDeltaPct, formatInteger, formatRoiMultiplier, formatUsd, type UsageDashboardData } from '../usageFormatters';

export interface UsageKpiCardsProps {
  totals: UsageDashboardData['totals'];
  savings: UsageDashboardData['savings'];
  comparison: UsageDashboardData['comparison'];
}

function DeltaBadge({ deltaPct }: { deltaPct: number | null | undefined }) {
  const formatted = formatDeltaPct(deltaPct);
  if (!formatted || deltaPct == null) return null;
  const toneClass = deltaPct > 0 ? styles.kpiDeltaUp : styles.kpiDeltaDown;
  return (
    <span className={`${styles.kpiDelta} ${toneClass}`} title={uiText('usage.kpi.vsPrevious')}>
      {formatted}
    </span>
  );
}

function computeMeteredDeltaPct(current: number, previous: number | null | undefined): number | null {
  if (previous == null || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

function DirectApiSpendCard({
  totals,
  savings,
  comparison,
}: {
  totals: UsageDashboardData['totals'];
  savings: UsageDashboardData['savings'];
  comparison: UsageDashboardData['comparison'];
}) {
  const meteredDelta = computeMeteredDeltaPct(totals.meteredSpendUsd, comparison?.prevMeteredSpendUsd);
  return (
    <article className={styles.kpiCard}>
      <div className={styles.kpiHeader}>
        <span className={styles.kpiLabel}>{uiText('usage.kpi.apiSpend')}</span>
      </div>
      <div className={styles.kpiValueRow}>
        <strong className={styles.kpiValue}>{formatUsd(totals.meteredSpendUsd)}</strong>
        <DeltaBadge deltaPct={meteredDelta} />
      </div>
      <div className={styles.kpiSubtext}>
        {savings.personalSubscriptionPeriodCostUsd > 0 ? (
          <span>
            {uiText('usage.billing.subscription')}: {formatUsd(savings.personalSubscriptionPeriodCostUsd)} · {uiText('usage.totalColumn')}:{' '}
            {formatUsd(savings.totalPersonalOutOfPocketUsd)}
          </span>
        ) : (
          <span>
            {uiText('usage.totalColumn')}: {formatUsd(savings.totalPersonalOutOfPocketUsd)} · {formatInteger(totals.pricedCalls)}{' '}
            {uiText('components.calls.c85faf')}
          </span>
        )}
      </div>
    </article>
  );
}

function ApiEquivalentCard({ totals, comparison }: { totals: UsageDashboardData['totals']; comparison: UsageDashboardData['comparison'] }) {
  return (
    <article className={styles.kpiCard}>
      <div className={styles.kpiHeader}>
        <span className={styles.kpiLabel}>{uiText('usage.kpi.apiEquiv')}</span>
      </div>
      <div className={styles.kpiValueRow}>
        <strong className={styles.kpiValue}>{formatUsd(totals.apiEquivUsd)}</strong>
        <DeltaBadge deltaPct={comparison?.apiEquivDeltaPct} />
      </div>
      <div className={styles.kpiSubtext}>
        <div className={styles.kpiBreakdownRow}>
          <span>
            {uiText('usage.accuracy.exact')}: {formatUsd(totals.exactApiEquivUsd)}
          </span>
          <span>·</span>
          <span>
            {uiText('usage.accuracy.estimated')}: {formatUsd(totals.estimatedApiEquivUsd)}
          </span>
        </div>
        <div className={styles.kpiBreakdownRow}>
          {totals.enterpriseApiEquivUsd > 0 ? (
            <span>
              {uiText('usage.billing.enterprise')} {formatUsd(totals.enterpriseApiEquivUsd)}
            </span>
          ) : null}
          {totals.subscriptionApiEquivUsd > 0 ? (
            <span>
              {uiText('usage.billing.subscription')} {formatUsd(totals.subscriptionApiEquivUsd)}
            </span>
          ) : null}
          {totals.freeApiEquivUsd > 0 ? (
            <span>
              {uiText('usage.billing.free')} {formatUsd(totals.freeApiEquivUsd)}
            </span>
          ) : null}
          {totals.localApiEquivUsd > 0 ? (
            <span>
              {uiText('usage.billing.local')} {formatUsd(totals.localApiEquivUsd)}
            </span>
          ) : null}
        </div>
        {totals.unpricedCalls > 0 ? <span>{uiText('usage.kpi.unpricedCount', { count: totals.unpricedCalls })}</span> : null}
      </div>
    </article>
  );
}

function SavingsSubtext({ savings, personalRoi }: { savings: UsageDashboardData['savings']; personalRoi: string | null }) {
  const corporateRoi = formatRoiMultiplier(savings.corporateRoiMultiplier) ?? '—';
  return (
    <div className={styles.kpiSubtext}>
      {savings.personalSubscriptionPeriodCostUsd > 0 ? (
        <span>
          {uiText('usage.billing.subscription')}: {formatUsd(savings.personalSubscriptionPeriodCostUsd)}
          {personalRoi ? ` · ROI ${personalRoi}` : ''}
        </span>
      ) : null}
      {savings.enterpriseApiEquivUsd > 0 ? <span>{uiText('usage.kpi.companyFundedNote')}</span> : null}
      {savings.corporateSeatPeriodCostUsd > 0 ? (
        <span>
          {uiText('usage.kpi.corporateRoi', {
            cost: formatUsd(savings.corporateSeatPeriodCostUsd),
            roi: corporateRoi,
          })}
        </span>
      ) : null}
    </div>
  );
}

function EstimatedSavingsCard({ savings }: { savings: UsageDashboardData['savings'] }) {
  const personalRoi = formatRoiMultiplier(savings.personalRoiMultiplier);
  const positiveSavings = savings.personalSavingsUsd > 0;
  const isNegativeRoi = savings.personalRoiMultiplier != null && savings.personalRoiMultiplier < 1;
  const roiToneClass = isNegativeRoi ? styles.kpiDeltaUp : styles.kpiDeltaDown;
  const cardClass = positiveSavings ? `${styles.kpiCard} ${styles.kpiCardPositive}` : styles.kpiCard;
  const valueClass = positiveSavings ? `${styles.kpiValue} ${styles.kpiValuePositive}` : styles.kpiValue;

  return (
    <article className={cardClass}>
      <div className={styles.kpiHeader}>
        <span className={styles.kpiLabel}>{uiText('usage.kpi.savings')}</span>
      </div>
      <div className={styles.kpiValueRow}>
        <strong className={valueClass}>{formatUsd(savings.personalSavingsUsd)}</strong>
        {personalRoi ? <span className={`${styles.kpiDelta} ${roiToneClass}`}>{personalRoi}</span> : null}
      </div>
      <SavingsSubtext savings={savings} personalRoi={personalRoi} />
    </article>
  );
}

function TokensAndCallsCard({ totals, comparison }: { totals: UsageDashboardData['totals']; comparison: UsageDashboardData['comparison'] }) {
  const cacheTotal = totals.cacheReadTokens + totals.cacheWriteTokens;
  return (
    <article className={styles.kpiCard}>
      <div className={styles.kpiHeader}>
        <span className={styles.kpiLabel}>{uiText('usage.kpi.tokensAndCalls')}</span>
      </div>
      <div className={styles.kpiValueRow}>
        <strong className={styles.kpiValue}>{formatCompactTokens(totals.totalTokens)}</strong>
        <DeltaBadge deltaPct={comparison?.tokensDeltaPct} />
      </div>
      <div className={styles.kpiSubtext}>
        <div className={styles.kpiBreakdownRow}>
          <span>
            {uiText('components.input.73f831')} {formatCompactTokens(totals.inputTokens)}
          </span>
          <span>·</span>
          <span>
            {uiText('usage.cacheColumn')} {formatCompactTokens(cacheTotal)}
          </span>
          <span>·</span>
          <span>
            {uiText('components.output.70db5e')} {formatCompactTokens(totals.outputTokens)}
          </span>
        </div>
        <div className={styles.kpiBreakdownRow}>
          <span>
            {formatInteger(totals.requests)} {uiText('components.calls.c85faf')}
          </span>
          {totals.hookCalls > 0 ? (
            <>
              <span>·</span>
              <span>
                {formatInteger(totals.hookCalls)} {uiText('console.hook.calls')}
              </span>
            </>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export function UsageKpiCards({ totals, savings, comparison }: UsageKpiCardsProps) {
  return (
    <section className={styles.kpis} aria-label={uiText('console.ai.usage.summary.33f38c')}>
      <DirectApiSpendCard totals={totals} savings={savings} comparison={comparison} />
      <ApiEquivalentCard totals={totals} comparison={comparison} />
      <EstimatedSavingsCard savings={savings} />
      <TokensAndCallsCard totals={totals} comparison={comparison} />
    </section>
  );
}

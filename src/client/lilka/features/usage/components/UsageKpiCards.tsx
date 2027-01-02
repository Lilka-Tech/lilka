import { t as uiText } from '@/client/lilka/i18n';
import styles from '../UsageView.module.css';
import { formatCompactTokens, formatInteger, formatRoiMultiplier, formatUsd, type UsageDashboardData } from '../usageFormatters';

export interface UsageKpiCardsProps {
  totals: UsageDashboardData['totals'];
  savings: UsageDashboardData['savings'];
}

function buildSavingsTooltip(savings: UsageDashboardData['savings']): string | undefined {
  const parts: string[] = [];
  const roi = formatRoiMultiplier(savings.personalRoiMultiplier);
  if (roi) parts.push(`ROI ${roi}`);
  if (savings.enterpriseApiEquivUsd > 0) parts.push(uiText('usage.kpi.companyFundedNote'));
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

function buildTokensTooltip(totals: UsageDashboardData['totals']): string {
  const cacheTotal = totals.cacheReadTokens + totals.cacheWriteTokens;
  return `${uiText('components.input.73f831')} ${formatCompactTokens(totals.inputTokens)} · ${uiText('usage.cacheColumn')} ${formatCompactTokens(cacheTotal)} · ${uiText('components.output.70db5e')} ${formatCompactTokens(totals.outputTokens)}`;
}

export function UsageKpiCards({ totals, savings }: UsageKpiCardsProps) {
  const hasSavings = savings.personalSavingsUsd > 0;
  const savingsTooltip = buildSavingsTooltip(savings);
  const tokensTooltip = buildTokensTooltip(totals);

  return (
    <section className={styles.kpis} aria-label={uiText('console.ai.usage.summary.33f38c')}>
      <article className={styles.kpiCard}>
        <span className={styles.kpiLabel}>{uiText('usage.kpi.spendShort')}</span>
        <strong className={styles.kpiValue}>{formatUsd(totals.meteredSpendUsd)}</strong>
        <span className={styles.kpiSubtext}>
          {savings.personalSubscriptionPeriodCostUsd > 0
            ? uiText('usage.kpi.plansOutOfPocket', {
                plans: formatUsd(savings.personalSubscriptionPeriodCostUsd),
                total: formatUsd(savings.totalPersonalOutOfPocketUsd),
              })
            : uiText('usage.kpi.directApiHint')}
        </span>
      </article>

      <article className={styles.kpiCard}>
        <span className={styles.kpiLabel}>{uiText('usage.kpi.apiEquivShort')}</span>
        <strong className={styles.kpiValue}>{formatUsd(totals.apiEquivUsd)}</strong>
        <span className={hasSavings ? `${styles.kpiSubtext} ${styles.kpiSubtextMutedAccent}` : styles.kpiSubtext} title={savingsTooltip}>
          {hasSavings
            ? uiText('usage.kpi.estSavings', { amount: formatUsd(savings.personalSavingsUsd) })
            : totals.unpricedCalls > 0
              ? uiText('usage.kpi.unpricedCount', { count: totals.unpricedCalls })
              : uiText('usage.kpi.apiEquivHint')}
        </span>
      </article>

      <article className={styles.kpiCard}>
        <span className={styles.kpiLabel}>{uiText('usage.kpi.tokensShort')}</span>
        <strong className={styles.kpiValue}>{formatCompactTokens(totals.totalTokens)}</strong>
        <span className={styles.kpiSubtext} title={tokensTooltip}>
          {uiText('usage.chart.detailTurns', { count: formatInteger(totals.requests) })}
        </span>
      </article>
    </section>
  );
}

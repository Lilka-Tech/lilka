import { useMemo, useState } from 'react';
import { Card } from '@/client/lilka/components/molecules/Card';
import { t as uiText } from '@/client/lilka/i18n';
import styles from '../UsageView.module.css';
import {
  billingCategoryLabel,
  formatCompactTokens,
  formatInteger,
  formatQuotaMetricValue,
  formatUsd,
  sourceDisplayName,
  type UsageDashboardData,
  type UsageOriginFilter,
  type UsageProviderItem,
} from '../usageFormatters';

export interface UsageProvidersTableProps {
  providers: UsageProviderItem[];
  availableProviders?: UsageDashboardData['availableProviders'];
  providerFilter?: string | null;
  onProviderFilterChange?: (next: string | null) => void;
  origin?: UsageOriginFilter;
  onOriginChange?: (next: UsageOriginFilter) => void;
}

type ProviderSortKey = 'providerName' | 'billingCategory' | 'requests' | 'totalTokens' | 'value';
type SortDirection = 'asc' | 'desc';

function providerPrimaryValue(provider: UsageProviderItem): number {
  if (provider.billingCategory === 'metered' && provider.directSpendUsd > 0) return provider.directSpendUsd;
  return provider.apiEquivUsd > 0 ? provider.apiEquivUsd : provider.directSpendUsd;
}

function formatProviderValue(provider: UsageProviderItem): string {
  const usd = providerPrimaryValue(provider);
  if (usd > 0) return formatUsd(usd);
  if (provider.providerCredits > 0) return formatQuotaMetricValue(provider.providerCredits, 'credits');
  return '—';
}

function compareProviders(a: UsageProviderItem, b: UsageProviderItem, key: ProviderSortKey, dir: SortDirection): number {
  const factor = dir === 'asc' ? 1 : -1;
  if (key === 'providerName') return a.providerName.localeCompare(b.providerName) * factor;
  if (key === 'billingCategory') return a.billingCategory.localeCompare(b.billingCategory) * factor;

  const metricOf = (p: UsageProviderItem): number => {
    switch (key) {
      case 'requests':
        return p.requests;
      case 'totalTokens':
        return p.totalTokens;
      case 'value':
        return providerPrimaryValue(p) || p.providerCredits;
    }
  };
  return (metricOf(a) - metricOf(b)) * factor;
}

function SortHead({
  label,
  sortKey,
  activeKey,
  direction,
  left,
  onToggle,
}: {
  label: string;
  sortKey: ProviderSortKey;
  activeKey: ProviderSortKey;
  direction: SortDirection;
  left?: boolean;
  onToggle: (key: ProviderSortKey) => void;
}) {
  const isActive = activeKey === sortKey;
  const ariaSort = isActive ? (direction === 'asc' ? 'ascending' : 'descending') : 'none';
  return (
    <th scope="col" className={`${styles.cell} ${left ? styles.headCellLeft : styles.headCell}`} aria-sort={ariaSort}>
      <button type="button" className={styles.sortBtn} onClick={() => onToggle(sortKey)}>
        <span>{label}</span>
        {isActive ? (
          <span className={styles.sortIndicator} aria-hidden="true">
            {direction === 'asc' ? '▲' : '▼'}
          </span>
        ) : null}
      </button>
    </th>
  );
}

export function UsageProvidersTable({
  providers,
  availableProviders = [],
  providerFilter = null,
  onProviderFilterChange,
  origin = 'all',
  onOriginChange,
}: UsageProvidersTableProps) {
  const [sortKey, setSortKey] = useState<ProviderSortKey>('value');
  const [direction, setDirection] = useState<SortDirection>('desc');

  const toggleSort = (nextKey: ProviderSortKey) => {
    if (sortKey === nextKey) {
      setDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(nextKey);
      setDirection(nextKey === 'providerName' || nextKey === 'billingCategory' ? 'asc' : 'desc');
    }
  };

  const sorted = useMemo(() => [...providers].sort((a, b) => compareProviders(a, b, sortKey, direction)), [providers, sortKey, direction]);

  const showProviderSelect = Boolean(onProviderFilterChange && availableProviders.length > 1);
  const showOriginSelect = Boolean(onOriginChange);

  const filterControls =
    showProviderSelect || showOriginSelect ? (
      <div className={styles.tableFilterGroup}>
        {showProviderSelect ? (
          <select
            className={styles.subtleSelect}
            aria-label={uiText('usage.table.filterProviderAria')}
            value={providerFilter ?? ''}
            onChange={(event) => onProviderFilterChange?.(event.target.value || null)}
          >
            <option value="">{uiText('usage.table.allProviders')}</option>
            {availableProviders.map((option) => (
              <option key={option.providerKey} value={option.providerKey}>
                {option.providerName}
              </option>
            ))}
          </select>
        ) : null}
        {showOriginSelect ? (
          <select
            className={styles.subtleSelect}
            aria-label={uiText('usage.origin.aria')}
            value={origin}
            onChange={(event) => onOriginChange?.(event.target.value as UsageOriginFilter)}
          >
            <option value="all">{uiText('usage.origin.all')}</option>
            <option value="lilka">{uiText('usage.origin.lilka')}</option>
            <option value="external">{uiText('usage.origin.external')}</option>
          </select>
        ) : null}
      </div>
    ) : undefined;

  if (providers.length === 0 && !providerFilter && origin === 'all') return null;

  return (
    <Card title={uiText('usage.table.byProviderTitle')} right={filterControls} pad={false}>
      <section className={styles.tableScroll} aria-label={uiText('usage.table.byProviderTitle')}>
        <table className={styles.table}>
          <thead>
            <tr className={styles.headRow}>
              <SortHead label={uiText('usage.table.provider')} sortKey="providerName" activeKey={sortKey} direction={direction} left onToggle={toggleSort} />
              <SortHead label={uiText('usage.table.billing')} sortKey="billingCategory" activeKey={sortKey} direction={direction} left onToggle={toggleSort} />
              <SortHead label={uiText('components.calls.c85faf')} sortKey="requests" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.kpi.tokensShort')} sortKey="totalTokens" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.table.value')} sortKey="value" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={5} className={`${styles.cell} ${styles.cellLeft} ${styles.cellMuted}`}>
                  {uiText('usage.noRecordsForFilterTitle')}
                </td>
              </tr>
            ) : (
              sorted.map((provider) => {
                const cacheTotal = provider.cacheReadTokens + provider.cacheWriteTokens;
                const tokenBreakdownTitle = `${uiText('components.input.73f831')} ${formatCompactTokens(provider.inputTokens)} · ${uiText('usage.cacheColumn')} ${formatCompactTokens(cacheTotal)} · ${uiText('components.output.70db5e')} ${formatCompactTokens(provider.outputTokens)}`;
                const sourcesLine = provider.sources.map(sourceDisplayName).join(', ');
                const showSourcesSub = sourcesLine && sourcesLine.toLowerCase() !== provider.providerName.toLowerCase();

                return (
                  <tr key={provider.providerKey}>
                    <td className={`${styles.cell} ${styles.cellProvider}`}>
                      <span className={styles.cellStrong}>{provider.providerName}</span>
                      {showSourcesSub ? <span className={styles.providerSourceMeta}>{sourcesLine}</span> : null}
                    </td>
                    <td className={`${styles.cell} ${styles.cellLeft}`}>
                      <span className={styles.billingTag}>{billingCategoryLabel(provider.billingCategory)}</span>
                    </td>
                    <td className={styles.cell}>{formatInteger(provider.requests)}</td>
                    <td className={styles.cell} title={tokenBreakdownTitle}>
                      {formatCompactTokens(provider.totalTokens)}
                    </td>
                    <td className={`${styles.cell} ${styles.cellStrong}`}>{formatProviderValue(provider)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </section>
    </Card>
  );
}

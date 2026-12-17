import { useMemo, useState } from 'react';
import { Chip, type ChipTone } from '@/client/lilka/components/atoms/Chip';
import { Card } from '@/client/lilka/components/molecules/Card';
import { t as uiText } from '@/client/lilka/i18n';
import styles from '../UsageView.module.css';
import {
  billingCategoryChipTone,
  billingCategoryLabel,
  formatCompactTokens,
  formatInteger,
  formatQuotaMetricValue,
  formatUsd,
  sourceDisplayName,
  type UsageProviderItem,
} from '../usageFormatters';

export interface UsageProvidersTableProps {
  providers: UsageProviderItem[];
}

type ProviderSortKey =
  | 'providerName'
  | 'billingCategory'
  | 'requests'
  | 'inputTokens'
  | 'cacheTokens'
  | 'outputTokens'
  | 'totalTokens'
  | 'directSpendUsd'
  | 'apiEquivUsd';

type SortDirection = 'asc' | 'desc';

function accuracyChip(mode: UsageProviderItem['accuracyMode']): { label: string; tone: ChipTone } {
  switch (mode) {
    case 'exact':
      return { label: uiText('usage.accuracy.exact'), tone: 'ok' };
    case 'mixed':
      return { label: uiText('usage.accuracy.mixed'), tone: 'run' };
    default:
      return { label: uiText('usage.accuracy.estimated'), tone: 'info' };
  }
}

function compareProviders(a: UsageProviderItem, b: UsageProviderItem, key: ProviderSortKey, dir: SortDirection): number {
  const factor = dir === 'asc' ? 1 : -1;
  if (key === 'providerName') return a.providerName.localeCompare(b.providerName) * factor;
  if (key === 'billingCategory') return a.billingCategory.localeCompare(b.billingCategory) * factor;

  const metricOf = (p: UsageProviderItem): number => {
    switch (key) {
      case 'requests':
        return p.requests;
      case 'inputTokens':
        return p.inputTokens;
      case 'cacheTokens':
        return p.cacheReadTokens + p.cacheWriteTokens;
      case 'outputTokens':
        return p.outputTokens;
      case 'totalTokens':
        return p.totalTokens;
      case 'directSpendUsd':
        return p.directSpendUsd > 0 ? p.directSpendUsd : p.providerCredits;
      case 'apiEquivUsd':
        return p.apiEquivUsd;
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
    <th className={`${styles.cell} ${left ? styles.headCellLeft : styles.headCell}`} aria-sort={ariaSort}>
      <button type="button" className={styles.sortBtn} onClick={() => onToggle(sortKey)}>
        <span>{label}</span>
        {isActive ? <span className={styles.sortIndicator}>{direction === 'asc' ? '▲' : '▼'}</span> : null}
      </button>
    </th>
  );
}

export function UsageProvidersTable({ providers }: UsageProvidersTableProps) {
  const [sortKey, setSortKey] = useState<ProviderSortKey>('apiEquivUsd');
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

  if (providers.length === 0) return null;

  return (
    <Card title={uiText('usage.table.providersTitle')} pad={false}>
      <div className={styles.tableScroll}>
        <table className={styles.table}>
          <thead>
            <tr className={styles.headRow}>
              <SortHead label={uiText('usage.table.provider')} sortKey="providerName" activeKey={sortKey} direction={direction} left onToggle={toggleSort} />
              <SortHead label={uiText('usage.table.billing')} sortKey="billingCategory" activeKey={sortKey} direction={direction} left onToggle={toggleSort} />
              <th className={`${styles.cell} ${styles.headCellLeft}`}>{uiText('usage.table.origins')}</th>
              <SortHead label={uiText('components.calls.c85faf')} sortKey="requests" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('components.input.73f831')} sortKey="inputTokens" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.cacheColumn')} sortKey="cacheTokens" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('components.output.70db5e')} sortKey="outputTokens" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.totalColumn')} sortKey="totalTokens" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.table.creditsOrReal')} sortKey="directSpendUsd" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.table.apiEquiv')} sortKey="apiEquivUsd" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <th className={`${styles.cell} ${styles.headCell}`}>{uiText('usage.table.accuracy')}</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((provider) => {
              const cacheTotal = provider.cacheReadTokens + provider.cacheWriteTokens;
              const accuracy = accuracyChip(provider.accuracyMode);
              const realOrCredits =
                provider.directSpendUsd > 0
                  ? formatUsd(provider.directSpendUsd)
                  : provider.providerCredits > 0
                    ? formatQuotaMetricValue(provider.providerCredits, 'credits')
                    : '—';

              return (
                <tr key={provider.providerKey}>
                  <td className={`${styles.cell} ${styles.cellModel}`}>
                    <span className={styles.cellStrong}>{provider.providerName}</span>
                  </td>
                  <td className={`${styles.cell} ${styles.cellLeft}`}>
                    <Chip tone={billingCategoryChipTone(provider.billingCategory)}>{billingCategoryLabel(provider.billingCategory)}</Chip>
                  </td>
                  <td className={`${styles.cell} ${styles.cellLeft}`}>{provider.sources.map(sourceDisplayName).join(', ')}</td>
                  <td className={styles.cell}>{formatInteger(provider.requests)}</td>
                  <td className={styles.cell}>{formatCompactTokens(provider.inputTokens)}</td>
                  <td className={styles.cell}>{formatCompactTokens(cacheTotal)}</td>
                  <td className={styles.cell}>{formatCompactTokens(provider.outputTokens)}</td>
                  <td className={`${styles.cell} ${styles.cellStrong}`}>{formatCompactTokens(provider.totalTokens)}</td>
                  <td className={styles.cell}>{realOrCredits}</td>
                  <td className={`${styles.cell} ${styles.cellStrong}`}>{formatUsd(provider.apiEquivUsd)}</td>
                  <td className={styles.cell}>
                    <Chip tone={accuracy.tone}>{accuracy.label}</Chip>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

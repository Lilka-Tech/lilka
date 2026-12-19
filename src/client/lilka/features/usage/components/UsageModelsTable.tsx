import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip, type ChipTone } from '@/client/lilka/components/atoms/Chip';
import { Card } from '@/client/lilka/components/molecules/Card';
import { t as uiText } from '@/client/lilka/i18n';
import styles from '../UsageView.module.css';
import { formatCompactTokens, formatUsd, pricingMethodLabel, sourceDisplayName, type UsageModelItem } from '../usageFormatters';

export interface UsageModelsTableProps {
  models: UsageModelItem[];
  onMapAlias: (pattern: string) => void;
}

type ModelSortKey = 'rawModel' | 'totalTokens' | 'directSpendUsd' | 'apiEquivUsd' | 'pricingMethod';
type SortDirection = 'asc' | 'desc';

function pricingMethodTone(method: string): ChipTone {
  switch (method) {
    case 'configured':
    case 'openrouter_exact':
    case 'cursor_retail':
      return 'ok';
    case 'openrouter_free_to_paid':
    case 'alias_reference':
      return 'info';
    default:
      return 'run';
  }
}

function compareModels(a: UsageModelItem, b: UsageModelItem, key: ModelSortKey, dir: SortDirection): number {
  const factor = dir === 'asc' ? 1 : -1;
  if (key === 'rawModel') return a.rawModel.localeCompare(b.rawModel) * factor;
  if (key === 'pricingMethod') return a.pricingMethod.localeCompare(b.pricingMethod) * factor;
  const metricOf = (m: UsageModelItem): number => {
    switch (key) {
      case 'totalTokens':
        return m.totalTokens;
      case 'directSpendUsd':
        return m.directSpendUsd;
      case 'apiEquivUsd':
        return m.apiEquivUsd;
    }
  };
  return (metricOf(a) - metricOf(b)) * factor;
}

const GENERIC_RAW_MODEL_NAMES = new Set(['auto', 'unknown', 'default', 'main']);

function buildAliasPrefillPattern(model: UsageModelItem): string {
  const raw = model.rawModel.trim();
  const source = (model.sources[0] ?? model.providers[0] ?? '').trim();
  if (source && GENERIC_RAW_MODEL_NAMES.has(raw.toLowerCase())) {
    return `${source}:${raw}`;
  }
  return raw;
}

function formatRatePerMillion(prompt: number | null, completion: number | null): string {
  if (prompt == null || completion == null) return '—';
  return `$${prompt.toFixed(2)} / $${completion.toFixed(2)}`;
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
  sortKey: ModelSortKey;
  activeKey: ModelSortKey;
  direction: SortDirection;
  left?: boolean;
  onToggle: (key: ModelSortKey) => void;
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

export function UsageModelsTable({ models, onMapAlias }: UsageModelsTableProps) {
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<ModelSortKey>('apiEquivUsd');
  const [direction, setDirection] = useState<SortDirection>('desc');

  const toggleSort = (nextKey: ModelSortKey) => {
    if (sortKey === nextKey) {
      setDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(nextKey);
      setDirection(nextKey === 'rawModel' || nextKey === 'pricingMethod' ? 'asc' : 'desc');
    }
  };

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? models.filter(
          (model) =>
            model.rawModel.toLowerCase().includes(q) ||
            (model.resolvedModel?.toLowerCase().includes(q) ?? false) ||
            model.providers.some((p) => p.toLowerCase().includes(q) || sourceDisplayName(p).toLowerCase().includes(q)),
        )
      : models;

    return [...filtered].sort((a, b) => compareModels(a, b, sortKey, direction));
  }, [models, search, sortKey, direction]);

  if (models.length === 0) return null;

  return (
    <Card
      title={uiText('usage.table.modelsTitle')}
      right={
        <input
          type="search"
          className={styles.modelSearchInput}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={uiText('usage.table.searchModelsPlaceholder')}
          aria-label={uiText('usage.table.searchModelsPlaceholder')}
        />
      }
      pad={false}
    >
      <div className={styles.tableScroll}>
        <table className={styles.table}>
          <thead>
            <tr className={styles.headRow}>
              <SortHead label={uiText('console.model.b3a01b')} sortKey="rawModel" activeKey={sortKey} direction={direction} left onToggle={toggleSort} />
              <th className={`${styles.cell} ${styles.headCellLeft}`}>{uiText('usage.table.openRouterRef')}</th>
              <th className={`${styles.cell} ${styles.headCellLeft}`}>{uiText('usage.table.provider')}</th>
              <SortHead label={uiText('usage.totalColumn')} sortKey="totalTokens" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <th className={`${styles.cell} ${styles.headCell}`}>{uiText('usage.table.ratePerMillion')}</th>
              <SortHead label={uiText('usage.table.apiSpend')} sortKey="directSpendUsd" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.table.apiEquiv')} sortKey="apiEquivUsd" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.table.pricingMethod')} sortKey="pricingMethod" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
            </tr>
          </thead>
          <tbody>
            {filteredAndSorted.length === 0 ? (
              <tr>
                <td colSpan={8} className={`${styles.cell} ${styles.cellLeft}`}>
                  {uiText('usage.table.noMatchingModels')}
                </td>
              </tr>
            ) : (
              filteredAndSorted.map((model) => {
                const canMap = model.pricingMethod === 'unpriced' || model.pricingMethod === 'alias_reference';
                return (
                  <tr key={`${model.rawModel}::${model.resolvedModel ?? ''}::${model.pricingMethod}`}>
                    <td className={`${styles.cell} ${styles.cellModel}`}>
                      <span className={`lk-mono ${styles.modelName}`}>{model.rawModel}</span>
                    </td>
                    <td className={`${styles.cell} ${styles.cellLeft}`}>
                      <span className={`lk-mono ${styles.modelResolved}`}>{model.resolvedModel ?? '—'}</span>
                    </td>
                    <td className={`${styles.cell} ${styles.cellLeft}`}>{model.providers.map(sourceDisplayName).join(', ')}</td>
                    <td className={`${styles.cell} ${styles.cellStrong}`}>{formatCompactTokens(model.totalTokens)}</td>
                    <td className={styles.cell}>{formatRatePerMillion(model.promptPerMillion, model.completionPerMillion)}</td>
                    <td className={styles.cell}>{formatUsd(model.directSpendUsd)}</td>
                    <td className={`${styles.cell} ${styles.cellStrong}`}>{formatUsd(model.apiEquivUsd)}</td>
                    <td className={styles.cell}>
                      <div className={styles.methodCell}>
                        <Chip tone={pricingMethodTone(model.pricingMethod)}>{pricingMethodLabel(model.pricingMethod)}</Chip>
                        {canMap ? (
                          <Button size="sm" variant="ghost" onClick={() => onMapAlias(buildAliasPrefillPattern(model))}>
                            {uiText('usage.actions.mapModel')}
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

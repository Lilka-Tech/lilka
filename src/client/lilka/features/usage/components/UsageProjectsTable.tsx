import { useMemo, useState } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Card } from '@/client/lilka/components/molecules/Card';
import { t as uiText } from '@/client/lilka/i18n';
import { UNASSIGNED_ID } from '../hooks/useUsageDashboardState';
import styles from '../UsageView.module.css';
import { billingCategoryChipTone, formatCompactTokens, formatInteger, formatUsd, type UsageProjectItem } from '../usageFormatters';

export interface UsageProjectsTableProps {
  projects: UsageProjectItem[];
  onSelectProject: (navId: string) => void;
}

type ProjectSortKey = 'name' | 'requests' | 'totalTokens' | 'directSpendUsd' | 'apiEquivUsd' | 'savings';
type SortDirection = 'asc' | 'desc';

const MAX_PROVIDER_CHIPS = 4;

function projectSavings(project: UsageProjectItem): number {
  return Math.max(0, project.apiEquivUsd - project.directSpendUsd);
}

function compareProjects(a: UsageProjectItem, b: UsageProjectItem, key: ProjectSortKey, dir: SortDirection): number {
  const factor = dir === 'asc' ? 1 : -1;
  if (key === 'name') {
    return a.projectName.localeCompare(b.projectName) * factor;
  }
  const metricOf = (p: UsageProjectItem): number => {
    switch (key) {
      case 'requests':
        return p.requests;
      case 'totalTokens':
        return p.totalTokens;
      case 'directSpendUsd':
        return p.directSpendUsd;
      case 'apiEquivUsd':
        return p.apiEquivUsd;
      case 'savings':
        return projectSavings(p);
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
  sortKey: ProjectSortKey;
  activeKey: ProjectSortKey;
  direction: SortDirection;
  left?: boolean;
  onToggle: (key: ProjectSortKey) => void;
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

export function UsageProjectsTable({ projects, onSelectProject }: UsageProjectsTableProps) {
  const [sortKey, setSortKey] = useState<ProjectSortKey>('apiEquivUsd');
  const [direction, setDirection] = useState<SortDirection>('desc');

  const toggleSort = (nextKey: ProjectSortKey) => {
    if (sortKey === nextKey) {
      setDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(nextKey);
      setDirection(nextKey === 'name' ? 'asc' : 'desc');
    }
  };

  const sorted = useMemo(() => [...projects].sort((a, b) => compareProjects(a, b, sortKey, direction)), [projects, sortKey, direction]);

  return (
    <Card title={uiText('usage.byProjectTitle')} pad={false}>
      <div className={styles.tableScroll}>
        <table className={styles.table}>
          <thead>
            <tr className={styles.headRow}>
              <SortHead label={uiText('agents.cognitive.project')} sortKey="name" activeKey={sortKey} direction={direction} left onToggle={toggleSort} />
              <th className={`${styles.cell} ${styles.headCellLeft}`}>{uiText('usage.table.providersUsed')}</th>
              <SortHead label={uiText('components.calls.c85faf')} sortKey="requests" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.totalColumn')} sortKey="totalTokens" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.table.apiSpend')} sortKey="directSpendUsd" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.table.apiEquiv')} sortKey="apiEquivUsd" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.table.savings')} sortKey="savings" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
            </tr>
          </thead>
          <tbody>
            {sorted.map((project) => {
              const targetId = project.projectId ?? UNASSIGNED_ID;
              const savings = projectSavings(project);
              const visibleChips = project.providerBreakdown.slice(0, MAX_PROVIDER_CHIPS);
              const overflowCount = Math.max(0, project.providerBreakdown.length - MAX_PROVIDER_CHIPS);

              return (
                <tr key={targetId} className={styles.projectRow}>
                  <td className={`${styles.cell} ${styles.cellModel}`}>
                    <button type="button" className={styles.projectBtn} onClick={() => onSelectProject(targetId)}>
                      <span>{project.projectName}</span>
                      {project.isHome || !project.projectId ? <Chip tone="default">{uiText('home.title')}</Chip> : null}
                      {project.projectKind === 'external' ? <Chip tone="info">{uiText('usage.meta.externalBadge')}</Chip> : null}
                    </button>
                  </td>
                  <td className={`${styles.cell} ${styles.providerChipsCell}`}>
                    <div className={styles.providerChipList}>
                      {visibleChips.map((chip) => {
                        const chipValue = chip.apiEquivUsd > 0 ? chip.apiEquivUsd : chip.directSpendUsd;
                        return (
                          <Chip key={chip.providerKey} tone={billingCategoryChipTone(chip.billingCategory)}>
                            {chip.providerName} · {formatUsd(chipValue)}
                          </Chip>
                        );
                      })}
                      {overflowCount > 0 ? <Chip tone="default">+{overflowCount}</Chip> : null}
                    </div>
                  </td>
                  <td className={styles.cell}>{formatInteger(project.requests)}</td>
                  <td className={`${styles.cell} ${styles.cellStrong}`}>{formatCompactTokens(project.totalTokens)}</td>
                  <td className={styles.cell}>{formatUsd(project.directSpendUsd)}</td>
                  <td className={`${styles.cell} ${styles.cellStrong}`}>{formatUsd(project.apiEquivUsd)}</td>
                  <td className={savings > 0 ? `${styles.cell} ${styles.savingsPositive}` : styles.cell}>{savings > 0 ? formatUsd(savings) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

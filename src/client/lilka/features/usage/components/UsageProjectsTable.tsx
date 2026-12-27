import { useMemo, useState } from 'react';
import { Card } from '@/client/lilka/components/molecules/Card';
import { t as uiText } from '@/client/lilka/i18n';
import styles from '../UsageView.module.css';
import { formatCompactTokens, formatInteger, formatUsd, type UsageProjectItem } from '../usageFormatters';

export interface UsageProjectsTableProps {
  projects: UsageProjectItem[];
  onSelectProject: (projectId: string) => void;
}

type ProjectSortKey = 'projectName' | 'requests' | 'totalTokens' | 'directSpendUsd' | 'apiEquivUsd';
type SortDirection = 'asc' | 'desc';

const MAX_INLINE_PROVIDERS = 3;

function compareProjects(a: UsageProjectItem, b: UsageProjectItem, key: ProjectSortKey, dir: SortDirection): number {
  const factor = dir === 'asc' ? 1 : -1;
  if (key === 'projectName') return a.projectName.localeCompare(b.projectName) * factor;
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
    }
  };
  return (metricOf(a) - metricOf(b)) * factor || a.projectName.localeCompare(b.projectName);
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

function formatProvidersSummary(project: UsageProjectItem): string {
  if (project.providerBreakdown.length === 0) return '—';
  const visible = project.providerBreakdown.slice(0, MAX_INLINE_PROVIDERS).map((chip) => chip.providerName);
  const overflow = project.providerBreakdown.length - visible.length;
  return overflow > 0 ? `${visible.join(', ')} +${overflow}` : visible.join(', ');
}

export function UsageProjectsTable({ projects, onSelectProject }: UsageProjectsTableProps) {
  const [sortKey, setSortKey] = useState<ProjectSortKey>('apiEquivUsd');
  const [direction, setDirection] = useState<SortDirection>('desc');

  const toggleSort = (nextKey: ProjectSortKey) => {
    if (sortKey === nextKey) {
      setDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(nextKey);
      setDirection(nextKey === 'projectName' ? 'asc' : 'desc');
    }
  };

  const sorted = useMemo(() => [...projects].sort((a, b) => compareProjects(a, b, sortKey, direction)), [projects, sortKey, direction]);

  if (sorted.length === 0) return null;

  return (
    <Card title={uiText('usage.byProjectTitle')} pad={false}>
      <section className={styles.tableScroll} aria-label={uiText('usage.byProjectTitle')}>
        <table className={styles.table}>
          <thead>
            <tr className={styles.headRow}>
              <SortHead label={uiText('agents.cognitive.project')} sortKey="projectName" activeKey={sortKey} direction={direction} left onToggle={toggleSort} />
              <th scope="col" className={`${styles.cell} ${styles.headCellLeft}`}>
                {uiText('usage.table.providersUsed')}
              </th>
              <SortHead label={uiText('components.calls.c85faf')} sortKey="requests" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.kpi.tokensShort')} sortKey="totalTokens" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.table.apiSpend')} sortKey="directSpendUsd" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
              <SortHead label={uiText('usage.table.value')} sortKey="apiEquivUsd" activeKey={sortKey} direction={direction} onToggle={toggleSort} />
            </tr>
          </thead>
          <tbody>
            {sorted.map((project) => {
              const rowKey = project.projectId ?? '__unassigned__';
              const selectable = Boolean(project.projectId);
              return (
                <tr key={rowKey} className={styles.projectRow}>
                  <td className={`${styles.cell} ${styles.cellProvider}`}>
                    {selectable ? (
                      <button type="button" className={styles.projectBtn} onClick={() => onSelectProject(project.projectId as string)}>
                        <span className={styles.cellStrong}>{project.projectName}</span>
                        {project.projectKind === 'external' ? <span className={styles.billingTag}>{uiText('usage.meta.externalBadge')}</span> : null}
                      </button>
                    ) : (
                      <span className={styles.projectLabelStatic}>
                        <span className={styles.cellStrong}>{project.projectName}</span>
                      </span>
                    )}
                  </td>
                  <td className={`${styles.cell} ${styles.cellLeft} ${styles.cellMuted}`}>{formatProvidersSummary(project)}</td>
                  <td className={styles.cell}>{formatInteger(project.requests)}</td>
                  <td className={styles.cell}>{project.totalTokens > 0 ? formatCompactTokens(project.totalTokens) : '—'}</td>
                  <td className={styles.cell}>{project.directSpendUsd > 0 ? formatUsd(project.directSpendUsd) : '$0.00'}</td>
                  <td className={`${styles.cell} ${project.apiEquivUsd > 0 ? styles.cellStrong : styles.cellMuted}`}>
                    {project.apiEquivUsd > 0 ? formatUsd(project.apiEquivUsd) : '$0.00'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </Card>
  );
}

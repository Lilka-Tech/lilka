import { Fragment } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { LineStationProgressItem } from '@/client/lilka/features/task-workflow/utils/lineExecutionModel';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './LineExecution.module.css';

export interface LineProgressStripProps {
  items: LineStationProgressItem[];
  totalPasses: number;
  totalReturns: number;
  taskStatus?: string | null;
  allExpanded?: boolean;
  onToggleExpandAll?: () => void;
  onJumpToVisit?: (visitKey: string) => void;
}

export function LineProgressStrip({ items, totalPasses, totalReturns, taskStatus, allExpanded, onToggleExpandAll, onJumpToVisit }: LineProgressStripProps) {
  if (items.length === 0) return null;

  const summaryLabel =
    totalPasses > 0 ? `${totalPasses} ${totalPasses === 1 ? 'passagem' : 'passagens'}` : `${items.length} ${items.length === 1 ? 'station' : 'stations'}`;

  return (
    <nav className={styles.progressStrip} aria-label={uiText('lines.monitor.stationsAria')}>
      <div className={styles.progressSummaryMeta}>
        <span>{summaryLabel}</span>
        {totalReturns > 0 ? (
          <span className={styles.progressSummaryReturn}>
            · {totalReturns} {totalReturns === 1 ? 'retorno' : 'retornos'}
          </span>
        ) : null}
        {totalPasses === 0 && taskStatus === 'completed' ? (
          <span className={styles.progressSummaryDone}>{uiText('lines.execution.completedSuffix')}</span>
        ) : null}
      </div>

      <div className={styles.progressStepsWrap}>
        {items.map((item, idx) => {
          const stepClass =
            item.status === 'waiting_human'
              ? `${styles.progressStep} ${styles.progressStepWaitingHuman}`
              : item.status === 'running'
                ? `${styles.progressStep} ${styles.progressStepRunning}`
                : item.status === 'error'
                  ? `${styles.progressStep} ${styles.progressStepError}`
                  : item.status === 'done'
                    ? `${styles.progressStep} ${styles.progressStepDone}`
                    : styles.progressStep;
          const dotClass =
            item.status === 'waiting_human'
              ? `${styles.statusDot} ${styles.statusDotWaitingHuman}`
              : item.status === 'running'
                ? `${styles.statusDot} ${styles.statusDotRunning}`
                : item.status === 'error'
                  ? `${styles.statusDot} ${styles.statusDotError}`
                  : item.status === 'done'
                    ? `${styles.statusDot} ${styles.statusDotDone}`
                    : styles.statusDot;
          const indexLabel = String(item.index).padStart(2, '0');
          return (
            <Fragment key={item.id}>
              {idx > 0 ? <span aria-hidden="true" className={styles.progressConnector} /> : null}
              <button
                type="button"
                className={stepClass}
                disabled={!item.latestVisitKey || !onJumpToVisit}
                onClick={() => {
                  if (item.latestVisitKey && onJumpToVisit) onJumpToVisit(item.latestVisitKey);
                }}
                title={item.agentName ? `${item.name} · ${item.agentName}` : item.name}
              >
                <span aria-hidden="true" className={dotClass} />
                <span className={styles.progressIndex}>{indexLabel}</span>
                <span>{item.name}</span>
                {item.returnCount > 0 ? <span className={styles.progressReturnTag}>↩{item.returnCount}</span> : null}
              </button>
            </Fragment>
          );
        })}
      </div>

      {onToggleExpandAll && totalPasses > 0 ? (
        <button type="button" className={styles.expandAllBtn} onClick={onToggleExpandAll}>
          <Icon
            name="Chev"
            size="sm"
            className={allExpanded ? `${styles.stationChevron} ${styles.stationChevronOpen}` : styles.stationChevron}
            aria-hidden="true"
          />
          <span>{allExpanded ? 'Recolher todas' : 'Expandir todas'}</span>
        </button>
      ) : null}
    </nav>
  );
}

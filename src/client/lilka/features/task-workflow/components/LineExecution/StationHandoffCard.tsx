import { useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { MessageResponse } from '@/client/lilka/components/vendor/ai-elements';
import type { StationHandoffModel } from '@/client/lilka/features/task-workflow/utils/lineExecutionModel';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import styles from './LineExecution.module.css';

function formatHandoffTime(value: Date | string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(UI_LOCALE, { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function StationHandoffCard({ handoff, nested = false }: { handoff: StationHandoffModel; nested?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const isReturn = handoff.direction === 'return';
  const isTerminal = handoff.direction === 'terminal';
  const isLong = handoff.instruction.length > 260 || handoff.instruction.split('\n').length > 4;
  const formattedTime = formatHandoffTime(handoff.createdAt);

  const showAgentsRow =
    Boolean(handoff.fromAgentName || handoff.toAgentName) &&
    (handoff.fromAgentName !== handoff.fromStationName || handoff.toAgentName !== handoff.toStationName);

  const cardClass = [
    styles.handoffCard,
    isReturn ? styles.handoffCardReturn : '',
    isTerminal ? styles.handoffCardTerminal : '',
    nested ? styles.handoffCardNested : '',
  ]
    .filter(Boolean)
    .join(' ');

  const kindTagClass = isReturn
    ? `${styles.handoffKindTag} ${styles.handoffKindReturn}`
    : isTerminal
      ? `${styles.handoffKindTag} ${styles.handoffKindTerminal}`
      : `${styles.handoffKindTag} ${styles.handoffKindForward}`;

  const kindLabel = isReturn ? `↩ Retorno #${Math.max(1, handoff.returnIndex)}` : isTerminal ? 'Finalização' : 'Avanço';

  return (
    <div className={nested ? `${styles.handoffWrap} ${styles.handoffWrapNested}` : styles.handoffWrap} data-handoff-direction={handoff.direction}>
      <div aria-hidden="true" className={styles.handoffStem} />
      <article className={cardClass} aria-label={`Handoff ${handoff.fromStationName} para ${handoff.toStationName}`}>
        <div className={styles.handoffTopRow}>
          <div className={styles.handoffRoute}>
            <Icon name={isTerminal ? 'Check' : 'Split'} size="sm" aria-hidden="true" className={styles.handoffIcon} />
            <span className={styles.handoffStation}>{handoff.fromStationName}</span>
            <span aria-hidden="true" className={styles.handoffArrow}>
              {isReturn ? '↩' : '→'}
            </span>
            <span className={styles.handoffStation}>{handoff.toStationName}</span>
          </div>
          <div className={styles.handoffMeta}>
            <span className={kindTagClass}>{kindLabel}</span>
            <span className={styles.handoffToolLabel}>{'via send_task'}</span>
            {formattedTime ? <span>{formattedTime}</span> : null}
          </div>
        </div>

        {showAgentsRow ? (
          <div className={styles.handoffAgents}>
            {handoff.fromAgentName ?? handoff.fromStationName}
            {handoff.toAgentName ? ` ${isReturn ? '↩' : '→'} ${handoff.toAgentName}` : ''}
          </div>
        ) : null}

        {handoff.instruction ? (
          <>
            <div className={isLong && !expanded ? `${styles.handoffBody} ${styles.handoffBodyClamped}` : styles.handoffBody}>
              <MessageResponse>{handoff.instruction}</MessageResponse>
            </div>
            {isLong ? (
              <button type="button" className={styles.handoffExpandBtn} onClick={() => setExpanded((value) => !value)}>
                {expanded ? 'Recolher instrução' : 'Ver instrução completa'}
              </button>
            ) : null}
          </>
        ) : null}
      </article>
      <div aria-hidden="true" className={styles.handoffStem} />
    </div>
  );
}

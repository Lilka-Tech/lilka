import { Fragment, type ReactNode, useEffect, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { type AgentMsgPart, AgentMsgPartsList } from '@/client/lilka/components/molecules/AgentMsg';
import type { StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { Text } from '@/client/lilka/components/ui/text';
import { MessageResponse } from '@/client/lilka/components/vendor/ai-elements';
import { useConversationPresentation } from '@/client/lilka/contexts/ConversationPresentationContext';
import type { StationVisitModel } from '@/client/lilka/features/task-workflow/utils/lineExecutionModel';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import styles from './LineExecution.module.css';
import { StationHandoffCard } from './StationHandoffCard';

export interface StationExecutionBlockProps {
  visit: StationVisitModel;
  defaultOpen: boolean;
  expandOverride?: { version: number; open: boolean } | null;
  isActive?: boolean;
  nested?: boolean;
  liveSlot?: ReactNode;
  renderHumanGateSlot?: (stepId: string, visitStatus: StatusKind) => ReactNode;
}

function formatCommentTime(value: Date | string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(UI_LOCALE, { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function statusDotClass(status: StatusKind): string {
  if (status === 'waiting_human') return `${styles.statusDot} ${styles.statusDotWaitingHuman}`;
  if (status === 'running') return `${styles.statusDot} ${styles.statusDotRunning}`;
  if (status === 'error') return `${styles.statusDot} ${styles.statusDotError}`;
  if (status === 'done') return `${styles.statusDot} ${styles.statusDotDone}`;
  return styles.statusDot;
}

function statusAriaLabel(status: StatusKind): string {
  if (status === 'waiting_human') return uiText('lines.status.waitingHuman');
  if (status === 'running') return 'Em execução';
  if (status === 'error') return 'Falhou';
  if (status === 'done') return 'Concluída';
  return 'Aguardando';
}

/** Splits reasoning/tool activity from the final deliverable text so the reader
 * can scan what tools ran vs what the agent actually concluded. */
function StationAgentContent({
  parts,
  fallbackOutput,
  isStreaming,
  emptyLabel,
}: {
  parts: AgentMsgPart[];
  fallbackOutput: string | null;
  isStreaming: boolean;
  emptyLabel?: string;
}) {
  if (parts.length === 0) {
    if (fallbackOutput) {
      return (
        <div className={styles.stationDeliverable}>
          <MessageResponse isStreaming={isStreaming}>{fallbackOutput}</MessageResponse>
        </div>
      );
    }
    return emptyLabel ? (
      <Text as="div" size={12} tone="muted">
        {emptyLabel}
      </Text>
    ) : null;
  }

  let trailingTextStart = parts.length;
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    if (parts[i]?.type === 'text') trailingTextStart = i;
    else break;
  }

  const hasPrecedingActivity = trailingTextStart > 0 && trailingTextStart < parts.length;
  if (!hasPrecedingActivity) {
    return (
      <div className={styles.stationDeliverable}>
        <AgentMsgPartsList parts={parts} compact={false} isStreaming={isStreaming} />
      </div>
    );
  }

  const activityParts = parts.slice(0, trailingTextStart);
  const deliverableParts = parts.slice(trailingTextStart);

  return (
    <div className={styles.stationContentSections}>
      <div className={styles.stationActivitySection}>
        <AgentMsgPartsList parts={activityParts} compact={false} isStreaming={isStreaming} />
      </div>
      <div className={styles.stationDeliverableSection}>
        <AgentMsgPartsList parts={deliverableParts} compact={false} isStreaming={isStreaming} />
      </div>
    </div>
  );
}

export function StationExecutionBlock({
  visit,
  defaultOpen,
  expandOverride,
  isActive = false,
  nested = false,
  liveSlot,
  renderHumanGateSlot,
}: StationExecutionBlockProps) {
  const presentation = useConversationPresentation();
  const forceOpen = presentation?.mode === 'detailed';
  const [localOpen, setLocalOpen] = useState(defaultOpen);

  useEffect(() => {
    if (expandOverride) {
      setLocalOpen(expandOverride.open);
    }
  }, [expandOverride]);

  const humanGateSlot = renderHumanGateSlot?.(visit.stepId, visit.status) ?? null;
  const open = forceOpen || isActive || Boolean(humanGateSlot) || localOpen;
  const passLabel = String(visit.passNumber).padStart(2, '0');
  const isParallel = visit.parallelTracks.length > 0;
  const isSubLine = Boolean(visit.subLine && visit.subLine.entries.length > 0);

  const rootClass = [
    styles.stationBlock,
    nested ? styles.stationBlockNested : '',
    visit.status === 'running' ? styles.stationBlockRunning : '',
    visit.status === 'error' ? styles.stationBlockError : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section
      id={visit.key}
      data-station-visit={visit.key}
      data-station-status={visit.status}
      data-station-kind={isParallel ? 'parallel' : isSubLine ? 'subline' : 'standard'}
      className={rootClass}
      aria-label={`Station ${passLabel} ${visit.stationName}`}
    >
      <button type="button" className={styles.stationHeader} aria-expanded={open} onClick={() => setLocalOpen((value) => !value)}>
        <div className={styles.stationHeaderMain}>
          <span className={styles.stationPassNumber}>{passLabel}</span>
          <span className={styles.stationName}>{visit.stationName}</span>

          {visit.agentName ? (
            <span className={styles.stationAgentInline}>
              <span aria-hidden="true" className={styles.stationSep}>
                ·
              </span>
              <span>{visit.agentName}</span>
            </span>
          ) : null}

          {isParallel ? (
            <span className={styles.stationKindLabel}>
              <Icon name="Split" size="sm" aria-hidden="true" />
              <span>
                {uiText('lines.execution.parallelPrefix')} {visit.parallelTracks.length} {uiText('lines.execution.tracksUnit')}
              </span>
            </span>
          ) : null}

          {isSubLine && visit.subLine ? (
            <span className={styles.stationKindLabelSubline}>
              <Icon name="Agency" size="sm" aria-hidden="true" />
              <span>
                {uiText('lines.execution.subLinePrefix')} {visit.subLine.lineName} ({visit.subLine.stationCount})
              </span>
            </span>
          ) : null}

          {visit.isReturn ? (
            <span className={styles.stationReturnBadge}>
              {uiText('lines.execution.returnPrefix')}
              {Math.max(1, visit.returnNumber)}
            </span>
          ) : null}
        </div>

        <div className={styles.stationHeaderMeta}>
          {visit.comments.length > 0 ? (
            <span className={styles.stationCommentCount} title={`${visit.comments.length} ${visit.comments.length === 1 ? 'comentário' : 'comentários'}`}>
              <Icon name="Chat" size="sm" aria-hidden="true" />
              <span>{visit.comments.length}</span>
            </span>
          ) : null}
          {visit.durationLabel ? <span className={styles.stationDuration}>{visit.durationLabel}</span> : null}
          <span className={statusDotClass(visit.status)} role="img" aria-label={statusAriaLabel(visit.status)} title={statusAriaLabel(visit.status)} />
          <Icon name="Chev" size="sm" className={open ? `${styles.stationChevron} ${styles.stationChevronOpen}` : styles.stationChevron} aria-hidden="true" />
        </div>
      </button>

      {!open && visit.previewText ? (
        <div className={styles.stationPreview} title={visit.previewText}>
          {visit.previewText}
        </div>
      ) : null}

      {open ? (
        <div className={styles.stationBody}>
          {humanGateSlot}
          {!isParallel && !isSubLine && !humanGateSlot ? (
            <StationAgentContent
              parts={visit.parts}
              fallbackOutput={visit.fallbackOutput}
              isStreaming={visit.status === 'running'}
              emptyLabel={
                !liveSlot
                  ? visit.status === 'waiting_human'
                    ? uiText('lines.status.waitingHuman')
                    : visit.status === 'running'
                      ? 'Station em execução…'
                      : 'Nenhuma saída registrada nesta station.'
                  : undefined
              }
            />
          ) : null}

          {isParallel ? (
            <div className={styles.parallelGrid} data-testid="station-parallel-grid">
              {visit.parallelTracks.map((track, trackIdx) => (
                <article key={track.key} className={styles.parallelTrack} data-parallel-track={track.stepId}>
                  <header className={styles.parallelTrackHeader}>
                    <div className={styles.parallelTrackIdentity}>
                      <span className={styles.parallelTrackIndex}>
                        {passLabel}.{trackIdx + 1}
                      </span>
                      <span className={styles.parallelTrackName}>{track.stationName}</span>
                      {track.agentName ? <span className={styles.parallelTrackAgent}>· {track.agentName}</span> : null}
                    </div>
                    <div className={styles.stationHeaderMeta}>
                      {track.durationLabel ? <span className={styles.stationDuration}>{track.durationLabel}</span> : null}
                      <span
                        className={statusDotClass(track.status)}
                        role="img"
                        aria-label={statusAriaLabel(track.status)}
                        title={statusAriaLabel(track.status)}
                      />
                    </div>
                  </header>
                  <div className={styles.parallelTrackBody}>
                    <StationAgentContent
                      parts={track.parts}
                      fallbackOutput={track.fallbackOutput}
                      isStreaming={track.status === 'running'}
                      emptyLabel={track.status === 'running' ? 'Trilha em execução…' : 'Sem saída registrada nesta trilha.'}
                    />
                  </div>
                </article>
              ))}
            </div>
          ) : null}

          {isSubLine && visit.subLine ? (
            <div className={styles.subLineFrame} data-testid="station-subline-frame">
              <div className={styles.subLineFrameHeader}>
                <Icon name="Agency" size="sm" aria-hidden="true" />
                <span className={styles.subLineFrameTitle}>{visit.subLine.lineName}</span>
                <span className={styles.subLineFrameCount}>
                  {visit.subLine.stationCount} {visit.subLine.stationCount === 1 ? 'station interna' : 'stations internas'}
                </span>
              </div>
              <div className={styles.subLineTrack}>
                {visit.subLine.entries.map((entry, idx) => {
                  if (entry.kind === 'handoff') {
                    return <StationHandoffCard key={entry.handoff.id} handoff={entry.handoff} nested />;
                  }
                  const nextIsStation = visit.subLine?.entries[idx + 1]?.kind === 'station';
                  return (
                    <Fragment key={entry.visit.key}>
                      <StationExecutionBlock
                        visit={entry.visit}
                        defaultOpen
                        expandOverride={expandOverride}
                        isActive={entry.visit.status === 'running' || entry.visit.status === 'waiting_human'}
                        nested
                        renderHumanGateSlot={renderHumanGateSlot}
                      />
                      {nextIsStation ? <div aria-hidden="true" className={styles.stationSpacer} /> : null}
                    </Fragment>
                  );
                })}
              </div>
            </div>
          ) : null}

          {isActive && liveSlot ? <div className={styles.liveInlineBox}>{liveSlot}</div> : null}

          {visit.comments.length > 0 ? (
            <div className={styles.stationComments}>
              {visit.comments.map((comment) => (
                <div key={comment.id} className={styles.stationCommentNote}>
                  <div className={styles.stationCommentHeader}>
                    <strong>{comment.authorName ?? visit.agentName ?? 'Agente'}</strong>
                    <span>{uiText('lines.execution.stationNote')}</span>
                    <span>· {formatCommentTime(comment.createdAt)}</span>
                  </div>
                  <MessageResponse>{comment.body}</MessageResponse>
                  {comment.evidence?.length ? (
                    <div className={styles.stationCommentEvidence}>
                      {uiText('lines.execution.evidenceLabel')} {comment.evidence.map((item) => item.label ?? `${item.kind}: ${item.ref}`).join(' · ')}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

import { Fragment, type ReactNode, useCallback, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { MessageResponse } from '@/client/lilka/components/vendor/ai-elements';
import {
  mapTaskStatus,
  type StepExecutionRecord,
  type TaskExecutionMessageLike,
  type TaskLike,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { buildLineExecutionModel, type LineCommentLike, type LineStationDefinition } from '@/client/lilka/features/task-workflow/utils/lineExecutionModel';
import { t as uiText } from '@/client/lilka/i18n';
import { HumanGateReviewPanel } from './HumanGateReviewPanel';
import styles from './LineExecution.module.css';
import { LineProgressStrip } from './LineProgressStrip';
import { StationExecutionBlock } from './StationExecutionBlock';
import { StationHandoffCard } from './StationHandoffCard';

export interface LineExecutionViewProps {
  task?: TaskLike | null;
  records: StepExecutionRecord[];
  messages: TaskExecutionMessageLike[];
  comments?: LineCommentLike[];
  stationDefinitions?: LineStationDefinition[];
  entryStepId?: string | null;
  originalTaskInput?: string | null;
  liveExecution?: ReactNode;
  emptyText?: string;
  onInspectTraces?: () => void;
}

export function LineExecutionView({
  task,
  records,
  messages,
  comments = [],
  stationDefinitions = [],
  entryStepId = null,
  originalTaskInput,
  liveExecution,
  emptyText = 'Aguardando a primeira station ser registrada.',
}: LineExecutionViewProps) {
  const model = useMemo(
    () =>
      buildLineExecutionModel({
        task,
        records,
        messages,
        comments,
        stationDefinitions,
        entryStepId,
      }),
    [comments, entryStepId, messages, records, stationDefinitions, task],
  );

  const defaultAllOpen = model.totalPasses <= 6;
  const [expandOverride, setExpandOverride] = useState<{ version: number; open: boolean } | null>(null);
  const allExpanded = expandOverride ? expandOverride.open : defaultAllOpen;

  const handleToggleExpandAll = useCallback(() => {
    setExpandOverride((prev) => ({
      version: (prev?.version ?? 0) + 1,
      open: !(prev ? prev.open : defaultAllOpen),
    }));
  }, [defaultAllOpen]);

  const handleJumpToVisit = useCallback((visitKey: string) => {
    const element = document.getElementById(visitKey);
    element?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const unattachedComments = useMemo(() => {
    if (comments.length === 0) return [];
    const attachedIds = new Set<string>();
    const collectFromEntries = (entries: typeof model.entries) => {
      for (const entry of entries) {
        if (entry.kind !== 'station') continue;
        for (const comment of entry.visit.comments) attachedIds.add(comment.id);
        for (const track of entry.visit.parallelTracks) {
          for (const comment of track.comments) attachedIds.add(comment.id);
        }
        if (entry.visit.subLine?.entries.length) collectFromEntries(entry.visit.subLine.entries);
      }
    };
    collectFromEntries(model.entries);
    return comments.filter((comment) => !attachedIds.has(comment.id));
  }, [comments, model.entries]);

  const promptText = originalTaskInput?.trim() || task?.input?.trim() || '';
  const outputText = typeof task?.output === 'string' ? task.output.trim() : '';
  const attachments = task?.attachments ?? [];
  const mappedStatus = task?.status ? mapTaskStatus(task.status) : null;
  const activeHumanGate = task?.status === 'waiting_human' && task.pendingHumanGate ? task.pendingHumanGate : null;

  const renderHumanGateSlot = useCallback(
    (stepId: string, visitStatus: StatusKind) => {
      if (!task?.id || !activeHumanGate) return null;
      if (visitStatus !== 'waiting_human' || activeHumanGate.stepId !== stepId) return null;
      return <HumanGateReviewPanel taskId={task.id} gate={activeHumanGate} comments={comments} />;
    },
    [activeHumanGate, comments, task?.id],
  );

  return (
    <div className={styles.root}>
      <LineProgressStrip
        items={model.progress}
        totalPasses={model.totalPasses}
        totalReturns={model.totalReturns}
        taskStatus={task?.status ?? null}
        allExpanded={allExpanded}
        onToggleExpandAll={handleToggleExpandAll}
        onJumpToVisit={handleJumpToVisit}
      />

      {promptText || attachments.length > 0 ? (
        <section className={styles.ioCard} aria-label={uiText('lines.execution.inputAria')}>
          <header className={styles.ioCardHeader}>
            <span className={styles.ioCardTitle}>
              <Icon name="Play" size="sm" aria-hidden="true" />
              <span>{uiText('lines.execution.inputAria')}</span>
            </span>
          </header>
          <div className={styles.ioCardBody}>
            {promptText ? <MessageResponse>{promptText}</MessageResponse> : null}
            {attachments.length > 0 ? (
              <div className={styles.attachmentsRow}>
                {attachments.map((attachment) => {
                  const filename = attachment.path.split(/[\\/]/).pop() || attachment.path;
                  return (
                    <span key={`${attachment.path}-${attachment.mimeType ?? ''}`} className={styles.attachmentChip}>
                      <Icon name="Paperclip" size="sm" aria-hidden="true" />
                      <span>{filename}</span>
                    </span>
                  );
                })}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {model.entries.length === 0 ? (
        activeHumanGate && task?.id ? (
          <HumanGateReviewPanel taskId={task.id} gate={activeHumanGate} comments={comments} />
        ) : outputText ? null : (
          <div className={styles.emptyState}>{liveExecution ?? emptyText}</div>
        )
      ) : (
        <div className={styles.track}>
          {model.entries.map((entry, idx) => {
            if (entry.kind === 'handoff') {
              return <StationHandoffCard key={entry.handoff.id} handoff={entry.handoff} />;
            }
            const { visit } = entry;
            const isActive = visit.key === model.activeVisitKey || visit.status === 'running' || visit.status === 'waiting_human';
            const isLastCompleted = !model.activeVisitKey && visit.key === model.lastCompletedVisitKey;
            const hasRichContainer = visit.parallelTracks.length > 0 || Boolean(visit.subLine);
            const defaultOpen = defaultAllOpen || isActive || isLastCompleted || hasRichContainer || visit.status === 'error';
            const nextIsStation = model.entries[idx + 1]?.kind === 'station';
            return (
              <Fragment key={visit.key}>
                <StationExecutionBlock
                  visit={visit}
                  defaultOpen={defaultOpen}
                  expandOverride={expandOverride}
                  isActive={isActive}
                  liveSlot={isActive && visit.status === 'running' ? liveExecution : undefined}
                  renderHumanGateSlot={renderHumanGateSlot}
                />
                {nextIsStation ? <div aria-hidden="true" className={styles.stationSpacer} /> : null}
              </Fragment>
            );
          })}
        </div>
      )}

      {unattachedComments.length > 0 ? (
        <section className={styles.ioCard} data-testid="line-task-comments" aria-label="Comentários da task">
          <header className={styles.ioCardHeader}>
            <span className={styles.ioCardTitle}>
              <Icon name="Chat" size="sm" aria-hidden="true" />
              <span>Comentários ({unattachedComments.length})</span>
            </span>
          </header>
          <div className={styles.taskCommentsList}>
            {unattachedComments.map((comment) => {
              const stationName = comment.stepId
                ? (stationDefinitions.find((def) => def.id === comment.stepId)?.name ?? records.find((rec) => rec.stepId === comment.stepId)?.stepName ?? null)
                : null;
              const authorLabel = comment.authorName?.trim() || (comment.authorType === 'user' ? 'Você' : stationName || 'Agente');
              const parsedDate = new Date(comment.createdAt);
              const timeLabel = Number.isNaN(parsedDate.getTime())
                ? ''
                : parsedDate.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
              return (
                <article key={comment.id} className={styles.stationCommentNote}>
                  <div className={styles.stationCommentHeader}>
                    <strong>{authorLabel}</strong>
                    {stationName && stationName !== authorLabel ? <span>· {stationName}</span> : null}
                    {comment.attempt != null ? <span>· #{comment.attempt}</span> : null}
                    {timeLabel ? <span>· {timeLabel}</span> : null}
                  </div>
                  <MessageResponse>{comment.body}</MessageResponse>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {outputText ? (
        <section
          className={mappedStatus === 'error' ? `${styles.ioCard} ${styles.ioCardError}` : styles.ioCard}
          data-testid="line-task-output"
          aria-label={uiText('lines.execution.outputAria')}
        >
          <header className={styles.ioCardHeader}>
            <span className={styles.ioCardTitle}>
              <Icon name={mappedStatus === 'error' ? 'TriangleAlert' : 'Check'} size="sm" aria-hidden="true" />
              <span>{uiText('lines.execution.outputAria')}</span>
            </span>
            {mappedStatus ? <StatusChip status={mappedStatus} /> : null}
          </header>
          <div className={styles.ioCardBody}>
            <MessageResponse>{outputText}</MessageResponse>
          </div>
        </section>
      ) : null}
    </div>
  );
}

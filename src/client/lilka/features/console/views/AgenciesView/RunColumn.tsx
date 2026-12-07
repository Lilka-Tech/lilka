import { type CSSProperties, type Ref, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Dot, type DotStatus } from '@/client/lilka/components/atoms/Dot';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { pickAgentAvatar, pickAgentColor } from '@/client/lilka/features/console/utils/agency-ui.helpers';
import { t as uiText } from '@/client/lilka/i18n';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import styles from './RunColumn.module.css';

export interface StepExecutionCardData {
  presentationDeferred?: boolean;
  key: string;
  taskId: string;
  stepId: string;
  attempt?: number | null;
  stepName: string;
  taskLabel: string;
  shortId: string;
  startedLabel: string;
  status: StatusKind;
  input: string | null;
  output: string | null;
  error?: string | null;
  agentName: string | null;
  agentId: string | null;
  validationStatus: 'pending' | 'approved' | 'changes_requested';
  executionVenue?: 'cloud' | null;
  groupMembers?: Array<{
    key: string;
    taskId: string;
    stepId: string;
    taskLabel: string;
    shortId: string;
    status: StatusKind;
    stepName: string;
  }>;
}

export interface RunColumnData {
  stepId: string;
  stepName: string;
  agentName: string | null;
  agentId: string | null;
  agentDescription: string | null;
  executions: StepExecutionCardData[];
}

export interface RunColumnProps {
  data: RunColumnData;
  variant?: 'full' | 'monitor';
  columnRef?: Ref<HTMLElement>;
  onOpenExecution?: (execution: StepExecutionCardData) => void;
  onRetry?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
  isActionPending?: boolean;
}

function monitorExecutionBorder(status: StatusKind): string {
  if (status === 'error') return 'color-mix(in srgb, var(--lk-err) 55%, var(--lk-border))';
  if (status === 'running') return 'color-mix(in srgb, var(--lk-accent) 70%, var(--lk-border))';
  return 'var(--lk-border)';
}

const STATUS_DOT: Record<StatusKind, DotStatus> = {
  cancelled: 'idle',
  queued: 'idle',
  running: 'run',
  done: 'ok',
  error: 'err',
  skipped: 'idle',
};

export const MONITOR_TASK_ROW_HEIGHT = 40;
export const MONITOR_TASK_GAP = 4;
export const MONITOR_VISIBLE_TASK_COUNT = 3;
export const MONITOR_TASK_LIST_HEIGHT = MONITOR_VISIBLE_TASK_COUNT * MONITOR_TASK_ROW_HEIGHT + (MONITOR_VISIBLE_TASK_COUNT - 1) * MONITOR_TASK_GAP;

function executionCountLabel(count: number): string {
  return count === 1 ? uiText('console.1.run.c8c6ae') : uiText('console.runs.bb6ba1', { value0: count });
}

function buildAgentStepTooltip(agentName: string | null, agentDescription: string | null): string {
  const description = agentDescription?.trim();
  if (description) return agentName ? `${agentName} — ${description}` : description;
  if (agentName) return uiText('console.no.description.provided.dadaa2', { value0: agentName });
  return uiText('console.no.agent.assigned.to.this.step.639839');
}

function CloudExecutionBadge() {
  return (
    <Text
      as="span" weight={700} tone="accent" className={styles.cloudBadge}
      title="Lilka Cloud"
    >
      <Icon name="Web" size="sm" className={styles.cloudBadgeIcon} />
      Cloud
    </Text>
  );
}

function AgentStepInfoButton({ agentName, agentDescription }: { agentName: string | null; agentDescription: string | null }) {
  if (!agentName && !agentDescription?.trim()) return null;

  return (
    <Tooltip label={buildAgentStepTooltip(agentName, agentDescription)}>
      <button
        type="button"
        aria-label={
          agentName ? uiText('console.description.of.agent.0b4618', { value0: agentName }) : uiText('console.description.of.this.step.s.agent.938897')
        }
        className={styles.infoButton}
        onClick={(event) => event.stopPropagation()}
      >
        <Icon name="Book" size="sm" className={styles.infoIcon} />
      </button>
    </Tooltip>
  );
}

export function RunColumn({ data, variant = 'full', columnRef, onOpenExecution, onRetry, onCancel, isActionPending }: RunColumnProps) {
  const isMonitor = variant === 'monitor';
  const color = pickAgentColor(data.agentId ?? data.stepId);
  const avatar = pickAgentAvatar(data.agentName ?? data.stepName);
  const titleId = `run-column-title-${data.stepId}`;

  return (
    <section ref={columnRef} className={isMonitor ? `${styles.column} ${styles.monitorColumn}` : styles.column} aria-labelledby={titleId}>
      {isMonitor ? (
        <div className={styles.monitorHeader}>
          <div className={styles.monitorHeaderRow}>
            <Text
              id={titleId}
              as="div" weight={700} tone="default" className={styles.monitorTitle}
              title={data.stepName}
            >
              {data.stepName}
            </Text>
            <AgentStepInfoButton agentName={data.agentName} agentDescription={data.agentDescription} />
          </div>
        </div>
      ) : (
        <div className={styles.header}>
          <Inline align="center" gap={8}>
            <Text
              aria-hidden="true"
              as="div" size={13} className={styles.avatar} style={{ background: color }}
            >
              {avatar}
            </Text>
            <div className={styles.titleColumn}>
              <div className={styles.titleRow}>
                <Text
                  id={titleId}
                  as="div" size={13} className={styles.title}
                  title={data.stepName}
                >
                  {data.stepName}
                </Text>
                <AgentStepInfoButton agentName={data.agentName} agentDescription={data.agentDescription} />
              </div>
              <Text as="div" tone="muted" className={styles.agentName}>
                {data.agentName ?? uiText('chat.no.agent.8262a9')}
              </Text>
            </div>
          </Inline>
          <Text as="div" tone="muted" className={styles.executionCount}>
            <Icon name="List" size="sm" />
            <span>{executionCountLabel(data.executions.length)}</span>
          </Text>
        </div>
      )}
      <div className={isMonitor ? `${styles.body} ${styles.monitorBody}` : styles.body}>
        {data.executions.length === 0 ? (
          isMonitor ? null : (
            <EmptyState
              icon="List"
              title={uiText('console.no.runs.for.this.step.f25d91')}
              description={uiText('console.run.an.agency.task.to.see.inputs.output.and.a74243')}
              density="inline"
              role="status"
            />
          )
        ) : (
          data.executions.map((execution) => (
            <ExecutionCard
              key={execution.key}
              data={execution}
              variant={variant}
              onOpen={onOpenExecution ? () => onOpenExecution(execution) : undefined}
              onOpenMember={onOpenExecution}
              onRetry={variant === 'full' ? onRetry : undefined}
              onCancel={variant === 'full' ? onCancel : undefined}
              isActionPending={isActionPending}
            />
          ))
        )}
      </div>
    </section>
  );
}

export interface ExecutionCardProps {
  data: StepExecutionCardData;
  variant?: 'full' | 'monitor';
  onOpen?: () => void;
  onOpenMember?: (execution: StepExecutionCardData) => void;
  onRetry?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
  isActionPending?: boolean;
}

function GroupMembersSection({
  members,
  onOpenMember,
  parent,
}: {
  members: NonNullable<StepExecutionCardData['groupMembers']>;
  onOpenMember?: (execution: StepExecutionCardData) => void;
  parent: StepExecutionCardData;
}) {
  if (members.length === 0) return null;

  return (
    <Stack gap={6}>
      <Text as="div" size={10} weight={700} tone="muted" className={styles.groupMembersTitle}>
        {uiText('components.tasks.in.the.same.workspace.42ce91')}
        {members.length})
      </Text>
      {members.map((member) => (
        <button
          key={member.key}
          type="button"
          className={styles.groupMemberRow}
          disabled={!onOpenMember}
          aria-label={uiText('console.open.task.63b931', { value0: member.taskLabel })}
          onClick={(event) => {
            event.stopPropagation();
            onOpenMember?.({
              ...parent,
              key: member.key,
              taskId: member.taskId,
              stepId: member.stepId,
              taskLabel: member.taskLabel,
              shortId: member.shortId,
              status: member.status,
              stepName: member.stepName,
              groupMembers: undefined,
            });
          }}
        >
          <Dot status={STATUS_DOT[member.status]} ariaLabel={`Status ${member.status}`} />
          <span
            className={styles.groupMemberLabel}
            title={member.taskLabel}
          >
            {member.taskLabel}
          </span>
          <Text as="span" size={10} tone="subtle" className={styles.groupMemberStep}>{member.stepName}</Text>
        </button>
      ))}
    </Stack>
  );
}

export function ExecutionCard({ data, variant = 'full', onOpen, onOpenMember, onRetry, onCancel, isActionPending }: ExecutionCardProps) {
  const isMonitor = variant === 'monitor';
  const canCancel = !isMonitor && (data.status === 'running' || data.status === 'queued');
  const canRetry = !isMonitor && (data.status === 'error' || data.status === 'skipped' || data.status === 'cancelled');
  const validationLabel =
    data.validationStatus === 'approved'
      ? uiText('components.validated.b154a7')
      : data.validationStatus === 'changes_requested'
        ? uiText('components.changes.4854f7')
        : uiText('console.pending.76603d');
  const preview = !isMonitor && (data.output?.trim() ? data.output : data.input?.trim() ? data.input : null);
  const previewLabel = data.output?.trim() ? uiText('components.output.70db5e') : uiText('components.input.73f831');
  const statusLabel =
    data.status === 'running'
      ? uiText('components.running.bb3647')
      : data.status === 'done'
        ? uiText('components.completed.8fb556')
        : data.status === 'error'
          ? uiText('components.failed.b7f7d6')
          : data.status;
  const openLabel = onOpen
    ? isMonitor
      ? uiText('console.open.history.for.task.step.7498d3', { value0: data.taskLabel, value1: data.stepName, value2: statusLabel })
      : uiText('console.open.run.8feb20', { value0: data.taskLabel })
    : uiText('console.run.19c432', { value0: data.taskLabel });

  if (isMonitor) {
    return (
      <div
        className={styles.monitorCard}
        style={{
          border: `1px solid ${monitorExecutionBorder(data.status)}`,
        }}
      >
        <button
          type="button"
          onClick={onOpen}
          aria-label={openLabel}
          disabled={!onOpen}
          className={styles.monitorCardButton}
          style={{
            cursor: onOpen ? 'pointer' : 'default',
          }}
        >
          <Dot status={STATUS_DOT[data.status]} ariaLabel={`Status ${data.status}`} />
          <span
            className={styles.taskLabel}
            title={data.taskLabel}
          >
            {data.taskLabel}
            {data.presentationDeferred && <small className={styles.deferredHint}>{uiText('chat.history.detail.open')}</small>}
          </span>
          {data.executionVenue === 'cloud' ? <CloudExecutionBadge /> : null}
        </button>
        {data.groupMembers && data.groupMembers.length > 0 && <GroupMembersSection members={data.groupMembers} onOpenMember={onOpenMember} parent={data} />}
      </div>
    );
  }

  return (
    <div
      aria-busy={isActionPending || undefined}
      className={styles.card}
      style={{
        border: `1px solid ${data.status === 'error' ? 'var(--lk-err)' : 'var(--lk-border)'}`,
        boxShadow: data.status === 'running' ? '0 0 0 3px var(--lk-run-soft)' : 'var(--lk-sh-1)',
      }}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label={openLabel}
        disabled={!onOpen}
        className={styles.cardButton}
        style={{
          cursor: onOpen ? 'pointer' : 'default',
        }}
      >
        <Inline align="center" gap={8}>
          <Dot status={STATUS_DOT[data.status]} ariaLabel={`Status ${data.status}`} />
          <div className={styles.titleColumn}>
            <div className={styles.taskTitle} title={data.taskLabel}>
              {data.taskLabel}
              {data.presentationDeferred && <small className={styles.deferredHint}>{uiText('chat.history.detail.open')}</small>}
            </div>
            <Text as="div" tone="subtle" className={`lk-mono ${styles.shortIdLine}`}>
              {data.shortId} · {data.startedLabel}
              {data.attempt && data.attempt > 1 ? uiText('console.attempt.2863a4', { value0: data.attempt }) : ''}
            </Text>
          </div>
          {data.executionVenue === 'cloud' ? <CloudExecutionBadge /> : null}
          <StatusChip status={data.status} />
        </Inline>

        <Text as="div" tone="muted" className={styles.validationLine}>
          <Icon name={data.validationStatus === 'approved' ? 'Check' : data.validationStatus === 'changes_requested' ? 'Flag' : 'Eye'} size="sm" />
          <span className={styles.nowrap}>{validationLabel}</span>
        </Text>

        {preview && !data.error && (
          <div className={styles.preview}>
            <div className={styles.previewLabel}>{previewLabel}</div>
            <div className={styles.previewCode}>{preview}</div>
          </div>
        )}

        {data.error && (
          <InlineStatus
            tone="error"
            icon="Flag"
            compact
            style={{
              fontSize: 11,
              lineHeight: 1.4,
              maxHeight: 64,
              overflow: 'hidden',
            }}
          >
            <span
              title={data.error}
              className={styles.errorText}
            >
              {data.error}
            </span>
          </InlineStatus>
        )}
      </button>

      {data.groupMembers && data.groupMembers.length > 0 && (
        <div className={styles.groupMembersFooter}>
          <GroupMembersSection members={data.groupMembers} onOpenMember={onOpenMember} parent={data} />
        </div>
      )}

      {(canCancel || canRetry) && (
        <div className={styles.actions}>
          {(canCancel || canRetry) && (
            <Inline wrap gap={6} align="stretch">
              {canCancel && onCancel && (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Icon name="X" size="sm" />}
                  className={styles.actionButton}
                  onClick={(event) => {
                    event.stopPropagation();
                    onCancel(data.taskId);
                  }}
                  disabled={isActionPending}
                  aria-label={uiText('console.cancel.run.05213a', { value0: data.taskLabel })}
                >
                  {uiText('console.cancel.run.ddadf8')}
                </Button>
              )}
              {canRetry && onRetry && (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Icon name="Refresh" size="sm" />}
                  className={styles.actionButton}
                  onClick={(event) => {
                    event.stopPropagation();
                    onRetry(data.taskId);
                  }}
                  disabled={isActionPending}
                  aria-label={uiText('console.rerun.task.e20f8e', { value0: data.taskLabel })}
                >
                  {uiText('components.rerun.task.42c61b')}
                </Button>
              )}
            </Inline>
          )}
        </div>
      )}
    </div>
  );
}

interface TaskLaunchFlyAnimationProps {
  text: string;
  from: DOMRect;
  to: DOMRect;
  onDone: () => void;
}

export function TaskLaunchFlyAnimation({ text, from, to, onDone }: TaskLaunchFlyAnimationProps) {
  const [style, setStyle] = useState<CSSProperties>(() => ({
    position: 'fixed',
    left: from.left,
    top: from.top,
    width: from.width,
    zIndex: 'var(--lk-z-dropdown)' as CSSProperties['zIndex'],
    pointerEvents: 'none',
    opacity: 1,
    transform: 'translate(0, 0) scale(1)',
    transition: 'none',
  }));

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      onDone();
      return;
    }

    const targetLeft = to.left + to.width * 0.08;
    const targetTop = to.top + 28;
    const deltaX = targetLeft - from.left;
    const deltaY = targetTop - from.top;

    const frame = window.requestAnimationFrame(() => {
      setStyle({
        position: 'fixed',
        left: from.left,
        top: from.top,
        width: Math.min(from.width, 320),
        zIndex: 'var(--lk-z-dropdown)' as CSSProperties['zIndex'],
        pointerEvents: 'none',
        opacity: 0,
        transform: `translate(${deltaX}px, ${deltaY}px) scale(0.82)`,
        transition: 'transform 620ms cubic-bezier(0.22, 1, 0.36, 1), opacity 620ms ease',
      });
    });

    const timer = window.setTimeout(onDone, 680);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [from.left, from.top, from.width, onDone, to.left, to.top, to.width]);

  return (
    <div style={style} aria-hidden="true">
      <div
        className={styles.flyCard}
      >
        {text}
      </div>
    </div>
  );
}

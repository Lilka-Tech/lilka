import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import {
  mapTaskStatus,
  type TaskLike,
  taskLabel,
  toShortId,
  toStartedLabel,
  upsertTaskCache,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { LiveProgress } from '@/client/lilka/features/console/views/AgenciesView/LiveProgress';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';
import { StepInspectorPanel } from '@/client/lilka/features/task-workflow/components/StepInspector';
import { TaskExecutionHistory } from '@/client/lilka/features/task-workflow/components/TaskExecutionHistory';
import { TaskRelationChain } from '@/client/lilka/features/task-workflow/components/TaskRelationChain';
import { TaskWorkflowSteps } from '@/client/lilka/features/task-workflow/components/TaskWorkflowSteps';
import { isCloudExecutionTask } from '@/client/lilka/features/task-workflow/hooks/cloud-task-kanban.helpers';
import { useLiveTaskProgress } from '@/client/lilka/features/task-workflow/hooks/useLiveTaskProgress';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { Grid, Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import styles from './AgencyTaskWorkspace.module.css';

export interface AgencyTaskWorkspaceProps {
  agencyId: string;
  projectId?: string | null;
}

export function AgencyTaskWorkspace({ agencyId, projectId }: AgencyTaskWorkspaceProps) {
  const utils = trpc.useUtils();
  const { columns, tasks, steps, isLoading, retryTask, cancelTask, isActionPending, agencyName } = useAgencyKanban(agencyId, {
    subscribeToVisibleTasks: true,
  });
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);

  const activeTask = useMemo(() => {
    if (activeTaskId) return tasks.find((task) => task.id === activeTaskId) ?? null;
    return tasks[0] ?? null;
  }, [activeTaskId, tasks]);
  const isCloudTask = isCloudExecutionTask(activeTask);
  const {
    lines: progressLines,
    reset: resetProgress,
    status: progressStatus,
    errorMessage,
  } = useLiveTaskProgress({
    taskId: activeTask?.id,
    subscribe: Boolean(activeTask) && !isCloudTask,
    enabled: Boolean(activeTask?.id) && !isCloudTask,
    executionVenue: activeTask?.executionVenue,
  });

  const selectedStep = useMemo(() => steps.find((step) => step.id === selectedStepId) ?? null, [selectedStepId, steps]);

  return (
    <section className={styles.root} aria-label={uiText('task-workflow.agency.tasks.4892f3')}>
      <div className={styles.layout}>
        <Stack className={styles.mainStack}>
          <div className={styles.form}>
            <AgencyTaskCreateForm
              agencyId={agencyId}
              projectId={projectId}
              onCreated={(task) => {
                const nextTask = task as unknown as TaskLike;
                upsertTaskCache(utils, agencyId, nextTask);
                setActiveTaskId(nextTask.id);
                resetProgress();
              }}
            />
          </div>

          <div className={styles.ticketList}>
            {isLoading && tasks.length === 0 && <EmptyBlock text={uiText('task-workflow.loading.agency.tasks.b03cbe')} />}
            {!isLoading && tasks.length === 0 && <EmptyBlock text={uiText('task-workflow.no.tasks.created.for.this.agency.create.the.first.c4a6fd')} />}
            {tasks.slice(0, 5).map((task) => (
              <AgencyTaskTicketCard
                key={task.id}
                task={task}
                agencyName={agencyName}
                active={activeTask?.id === task.id}
                onSelect={() => {
                  setActiveTaskId(task.id);
                  resetProgress();
                }}
                onRetry={retryTask}
                onCancel={cancelTask}
                isActionPending={isActionPending}
              />
            ))}
          </div>

          {activeTask && (
            <div className={styles.workflow}>
              <Inline
                gap={8} align="center" wrap className={styles.workflowHeader}
              >
                <Icon name="Git" size="sm" />
                <span className={styles.workflowTitle}>
                  {uiText('components.task.workflow.1315b9')}
                </span>
                <Text as="span" tone="subtle" className={styles.workflowId}>
                  {toShortId(activeTask.id)}
                </Text>
              </Inline>
              {activeTask.status === 'failed' && (
                <Text
                  as="div"
                  role="alert"
                  size={12}
                  tone="err"
                  leading={1.45}
                  className={styles.failureAlert}
                >
                  {errorMessage ??
                    activeTask.stepExecutions?.find((record) => record.status === 'failed')?.output ??
                    uiText('console.the.task.failed.during.execution.6db32a')}
                </Text>
              )}
              {isCloudTask && (
                <Grid gap={10}>
                  <div>
                    <div className={styles.outputHeading}>Output</div>
                    <div className={styles.outputBody}>
                      {activeTask.output || uiText('chat.no.output.recorded.for.this.step.7882f2')}
                    </div>
                  </div>
                  <TaskExecutionHistory records={[]} task={activeTask} agencyName={agencyName} relatedTasks={tasks} />
                </Grid>
              )}
              {!isCloudTask &&
                (activeTask.status === 'running' ||
                  activeTask.status === 'completed' ||
                  activeTask.status === 'failed' ||
                  activeTask.status === 'cancelled') && (
                  <LiveProgress
                    lines={progressLines}
                    status={activeTask.status}
                    records={(activeTask.stepExecutions ?? []).map((record) => ({
                      stepName: record.stepName,
                      parentStepId: record.parentStepId,
                    }))}
                  />
                )}
              {!isCloudTask && progressLines.length === 0 && activeTask.status === 'running' && (
                <EmptyBlock text={uiText('task-workflow.waiting.for.agent.activity.853953')} />
              )}
              {!isCloudTask && progressStatus === 'error' && activeTask.status !== 'failed' && errorMessage && <EmptyBlock text={errorMessage} />}
              <TaskRelationChain
                task={activeTask}
                relatedTasks={tasks}
                agencyName={agencyName}
                onSelectTask={(taskId) => {
                  setActiveTaskId(taskId);
                  resetProgress();
                }}
              />
              {!isCloudTask &&
                (steps.length === 0 ? (
                  <EmptyBlock text={uiText('task-workflow.this.agency.has.no.workflow.steps.yet.aef718')} />
                ) : (
                  <TaskWorkflowSteps
                    task={activeTask}
                    steps={columns
                      .filter((column) => {
                        const step = steps.find((item) => item.id === column.stepId);
                        return step?.stepKind !== 'final' && step?.name !== 'Finalizado';
                      })
                      .map((column) => ({
                        stepId: column.stepId,
                        stepName: column.stepName,
                        agentName: column.agentName,
                      }))}
                    activeStepId={selectedStepId}
                    onSelectStep={setSelectedStepId}
                  />
                ))}
            </div>
          )}
        </Stack>

        {selectedStep && !isCloudTask && <StepInspectorPanel step={selectedStep} onClose={() => setSelectedStepId(null)} />}
      </div>
    </section>
  );
}

function AgencyTaskTicketCard({
  task,
  agencyName,
  active,
  onSelect,
  onRetry,
  onCancel,
  isActionPending,
}: {
  task: TaskLike;
  agencyName: string;
  active: boolean;
  onSelect: () => void;
  onRetry: (taskId: string) => void;
  onCancel: (taskId: string) => void;
  isActionPending: boolean;
}) {
  const status = mapTaskStatus(task.status);
  const canCancel = status === 'running' || status === 'queued';
  const canRetry = status === 'error' || status === 'skipped' || status === 'cancelled';
  const currentStatusColor = statusColor(status);

  return (
    <div
      className={styles.ticketCard}
      style={{
        border: `1px solid ${active ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
        background: active ? 'var(--lk-accent-soft)' : 'var(--lk-panel)',
        boxShadow: active ? '0 0 0 2px var(--lk-accent-ring)' : `inset 0 0 0 1px color-mix(in oklab, ${currentStatusColor} 18%, transparent)`,
      }}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={active}
        aria-label={uiText('task-workflow.select.task.5dc2c5', { value0: taskLabel(task, agencyName || uiText('components.task.839905')) })}
        className={styles.ticketButton}
      >
        <Inline gap={8} align="start">
          <div className={styles.ticketMain}>
            <div className={styles.ticketTitle}>
              {taskLabel(task, agencyName || uiText('components.task.839905'))}
            </div>
            <Inline gap={6} align="center" wrap className={styles.ticketMeta}>
              <span className={styles.mono}>{toShortId(task.id)}</span>
              <span>{toStartedLabel(task.createdAt)}</span>
            </Inline>
          </div>
          <span className={styles.statusChipWrap}>
            <StatusChip status={status} />
          </span>
        </Inline>
      </button>
      {(canCancel || canRetry) && (
        <div className={styles.ticketActions}>
          {canCancel && (
            <Button
              variant="ghost"
              size="sm"
              disabled={isActionPending}
              onClick={() => onCancel(task.id)}
              aria-label={uiText('task-workflow.cancel.task.596247', { value0: toShortId(task.id) })}
            >
              <Icon name="X" size="sm" /> {uiText('components.cancel.c111e0')}
            </Button>
          )}
          {canRetry && (
            <Button
              variant="ghost"
              size="sm"
              disabled={isActionPending}
              onClick={() => onRetry(task.id)}
              aria-label={uiText('task-workflow.rerun.task.d098b3', { value0: toShortId(task.id) })}
            >
              <Icon name="Refresh" size="sm" /> {uiText('chat.run.again.d22162')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function EmptyBlock({ text }: { text: string }) {
  return (
    <Text
      as="div"
      size={12}
      tone="muted"
      leading={1.45}
      className={styles.emptyBlock}
    >
      {text}
    </Text>
  );
}

function statusColor(status: StatusKind): string {
  if (status === 'done') return 'var(--lk-ok)';
  if (status === 'running') return 'var(--lk-run)';
  if (status === 'error') return 'var(--lk-err)';
  return 'var(--lk-fg-4)';
}

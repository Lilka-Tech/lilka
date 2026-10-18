import { type CSSProperties, useMemo, useState } from 'react';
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

export interface AgencyTaskWorkspaceProps {
  agencyId: string;
  projectId?: string | null;
}

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
  overflow: 'hidden',
};

const formStyle: CSSProperties = {
  margin: 12,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
};

const ticketListStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: '0 12px 12px',
  minWidth: 0,
};

const workflowStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  padding: '0 12px 12px',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  minWidth: 0,
};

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
    <section style={rootStyle} aria-label={uiText('task-workflow.agency.tasks.4892f3')}>
      <div style={{ display: 'flex', flex: 1, minHeight: 0, minWidth: 0 }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <div style={formStyle}>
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

          <div style={ticketListStyle}>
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
            <div style={workflowStyle}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                  fontSize: 11,
                  color: 'var(--lk-fg-3)',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  minWidth: 0,
                }}
              >
                <Icon name="Git" size="sm" />
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {uiText('components.task.workflow.1315b9')}
                </span>
                <span style={{ marginLeft: 'auto', fontFamily: 'var(--lk-ff-mono)', color: 'var(--lk-fg-4)', overflowWrap: 'anywhere' }}>
                  {toShortId(activeTask.id)}
                </span>
              </div>
              {activeTask.status === 'failed' && (
                <div
                  role="alert"
                  style={{
                    border: '1px solid color-mix(in oklab, var(--lk-err) 35%, var(--lk-border))',
                    background: 'color-mix(in oklab, var(--lk-err) 10%, var(--lk-panel))',
                    borderRadius: 8,
                    padding: 10,
                    fontSize: 12,
                    lineHeight: 1.45,
                    color: 'var(--lk-err)',
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {errorMessage ??
                    activeTask.stepExecutions?.find((record) => record.status === 'failed')?.output ??
                    uiText('console.the.task.failed.during.execution.6db32a')}
                </div>
              )}
              {isCloudTask && (
                <div style={{ display: 'grid', gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 10.5, textTransform: 'uppercase', color: 'var(--lk-fg-4)', fontWeight: 600, marginBottom: 6 }}>Output</div>
                    <div style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--lk-ff-mono)', fontSize: 11.5, lineHeight: 1.55, color: 'var(--lk-fg-2)' }}>
                      {activeTask.output || uiText('chat.no.output.recorded.for.this.step.7882f2')}
                    </div>
                  </div>
                  <TaskExecutionHistory records={[]} task={activeTask} agencyName={agencyName} relatedTasks={tasks} />
                </div>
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
        </div>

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
      style={{
        border: `1px solid ${active ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
        borderRadius: 8,
        background: active ? 'var(--lk-accent-soft)' : 'var(--lk-panel)',
        boxShadow: active ? '0 0 0 2px var(--lk-accent-ring)' : `inset 0 0 0 1px color-mix(in oklab, ${currentStatusColor} 18%, transparent)`,
        minWidth: 0,
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={active}
        aria-label={uiText('task-workflow.select.task.5dc2c5', { value0: taskLabel(task, agencyName || uiText('components.task.839905')) })}
        style={{
          width: '100%',
          minHeight: 44,
          padding: 10,
          border: 0,
          background: 'transparent',
          color: 'inherit',
          textAlign: 'left',
          fontFamily: 'var(--lk-ff)',
          cursor: 'pointer',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--lk-fg)', lineHeight: 1.35, overflowWrap: 'anywhere' }}>
              {taskLabel(task, agencyName || uiText('components.task.839905'))}
            </div>
            <div style={{ marginTop: 5, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
              <span style={{ fontFamily: 'var(--lk-ff-mono)' }}>{toShortId(task.id)}</span>
              <span>{toStartedLabel(task.createdAt)}</span>
              {task.agencyVersionLabel && <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{task.agencyVersionLabel}</span>}
            </div>
          </div>
          <span style={{ flexShrink: 0 }}>
            <StatusChip status={status} />
          </span>
        </div>
      </button>
      {(canCancel || canRetry) && (
        <div style={{ display: 'flex', gap: 6, padding: '0 10px 10px', flexWrap: 'wrap' }}>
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
    <div
      style={{
        padding: 14,
        border: '1px dashed var(--lk-border)',
        borderRadius: 8,
        color: 'var(--lk-fg-3)',
        fontSize: 12,
        lineHeight: 1.45,
        textAlign: 'center',
        overflowWrap: 'anywhere',
      }}
    >
      {text}
    </div>
  );
}

function statusColor(status: StatusKind): string {
  if (status === 'done') return 'var(--lk-ok)';
  if (status === 'running') return 'var(--lk-run)';
  if (status === 'error') return 'var(--lk-err)';
  return 'var(--lk-fg-4)';
}

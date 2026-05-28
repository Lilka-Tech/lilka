import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgencyTaskCreateForm } from '@/client/lilka/components/molecules/AgencyTaskCreateForm';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import {
  mapTaskStatus,
  type TaskLike,
  taskLabel,
  toShortId,
  toStartedLabel,
  upsertTaskCache,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import {
  appendLiveProgressLine,
  LiveProgress,
  type LiveProgressLine,
  toLiveProgressLine,
} from '@/client/lilka/features/console/views/AgenciesView/LiveProgress';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { trpc } from '@/client/lilka/service';

export interface AgencyTaskWorkspaceProps {
  agencyId: string;
}

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const formStyle: CSSProperties = {
  margin: 12,
  display: 'flex',
  flexDirection: 'column',
};

const ticketListStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: '0 12px 12px',
};

const workflowStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  padding: '0 12px 12px',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

export function AgencyTaskWorkspace({ agencyId }: AgencyTaskWorkspaceProps) {
  const utils = trpc.useUtils();
  const { columns, tasks, steps, isLoading, retryTask, cancelTask, isActionPending, agencyName } = useAgencyKanban(agencyId);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [progressLines, setProgressLines] = useState<LiveProgressLine[]>([]);

  const activeTask = useMemo(() => {
    if (activeTaskId) return tasks.find((task) => task.id === activeTaskId) ?? tasks[0] ?? null;
    return tasks[0] ?? null;
  }, [activeTaskId, tasks]);
  const timelineQuery = trpc.tasksRouter.queryTaskExecutionTimeline.useQuery(
    { taskId: activeTask?.id ?? '00000000-0000-0000-0000-000000000000' },
    {
      enabled: Boolean(activeTask?.id),
    },
  );

  useEffect(() => {
    const timeline = timelineQuery.data;
    if (!timeline) return;
    const eventLines = (timeline.events ?? [])
      .map((event) => toLiveProgressLine(event as unknown as Record<string, unknown>))
      .filter((line): line is LiveProgressLine => Boolean(line));
    const messageLines = timeline.messages.flatMap((message) =>
      (message.streamParts ?? [])
        .map((part) => toLiveProgressLine({ ...part, taskId: timeline.task.id, stepId: message.stepId ?? undefined }))
        .filter((line): line is LiveProgressLine => Boolean(line)),
    );
    setProgressLines(eventLines.length > 0 ? eventLines : messageLines);
  }, [timelineQuery.data]);

  trpc.tasksRouter.subscribeTaskExecutionEvents.useSubscription(
    { taskId: activeTask?.id ?? '00000000-0000-0000-0000-000000000000' },
    {
      enabled: Boolean(activeTask?.id && activeTask.status === 'running'),
      onData: (raw) => {
        const line = toLiveProgressLine(raw as unknown as Record<string, unknown>);
        if (line) setProgressLines((current) => appendLiveProgressLine(current, line));
      },
    },
  );

  return (
    <section style={rootStyle} aria-label="Tasks da agência">
      <div style={formStyle}>
        <AgencyTaskCreateForm
          agencyId={agencyId}
          onCreated={(task) => {
            const nextTask = task as unknown as TaskLike;
            upsertTaskCache(utils, agencyId, nextTask);
            setActiveTaskId(nextTask.id);
            setProgressLines([]);
          }}
        />
      </div>

      <div style={ticketListStyle}>
        {isLoading && tasks.length === 0 && <EmptyBlock text="Carregando tasks..." />}
        {!isLoading && tasks.length === 0 && <EmptyBlock text="Nenhuma task criada para esta agência." />}
        {tasks.slice(0, 5).map((task) => (
          <AgencyTaskTicketCard
            key={task.id}
            task={task}
            agencyName={agencyName}
            active={activeTask?.id === task.id}
            onSelect={() => {
              setActiveTaskId(task.id);
              setProgressLines([]);
            }}
            onRetry={retryTask}
            onCancel={cancelTask}
            isActionPending={isActionPending}
          />
        ))}
      </div>

      {activeTask && (
        <div style={workflowStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 700, textTransform: 'uppercase' }}>
            <Icon name="Git" size="sm" />
            Workflow da task
            <span style={{ marginLeft: 'auto', fontFamily: 'var(--lk-ff-mono)', color: 'var(--lk-fg-4)' }}>{toShortId(activeTask.id)}</span>
          </div>
          {progressLines.length > 0 && (
            <LiveProgress
              lines={progressLines}
              records={(activeTask.stepExecutions ?? []).map((record) => ({
                stepName: record.stepName,
                parentStepId: record.parentStepId,
              }))}
            />
          )}
          {steps.length === 0 ? <EmptyBlock text="Nenhum passo definido para esta agência." /> : <TaskWorkflowSteps task={activeTask} columns={columns} />}
        </div>
      )}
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
  const canRetry = status === 'error' || status === 'skipped';

  return (
    <div
      style={{
        border: `1px solid ${active ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
        borderLeft: `4px solid ${statusColor(status)}`,
        borderRadius: 8,
        background: active ? 'var(--lk-accent-soft)' : 'var(--lk-panel)',
        boxShadow: active ? '0 0 0 2px var(--lk-accent-ring)' : 'var(--lk-sh-1)',
      }}
    >
      <button
        type="button"
        onClick={onSelect}
        style={{
          width: '100%',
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
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--lk-fg)', lineHeight: 1.35 }}>{taskLabel(task, agencyName || 'Task')}</div>
            <div style={{ marginTop: 5, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
              <span style={{ fontFamily: 'var(--lk-ff-mono)' }}>{toShortId(task.id)}</span>
              <span>{toStartedLabel(task.createdAt)}</span>
              {task.agencyVersionLabel && <span>{task.agencyVersionLabel}</span>}
            </div>
          </div>
          <StatusChip status={status} />
        </div>
      </button>
      {(canCancel || canRetry) && (
        <div style={{ display: 'flex', gap: 6, padding: '0 10px 10px' }}>
          {canCancel && (
            <Button variant="ghost" size="sm" disabled={isActionPending} onClick={() => onCancel(task.id)}>
              <Icon name="X" size="sm" /> Cancelar
            </Button>
          )}
          {canRetry && (
            <Button variant="ghost" size="sm" disabled={isActionPending} onClick={() => onRetry(task.id)}>
              <Icon name="Refresh" size="sm" /> Re-rodar
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function TaskWorkflowSteps({
  task,
  columns,
}: {
  task: TaskLike;
  columns: Array<{
    stepId: string;
    stepName: string;
    order: number;
    agentName: string | null;
    executions: Array<{ taskId: string; status: StatusKind; output: string | null; input: string | null }>;
  }>;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      {columns.map((column) => {
        const execution = column.executions.find((item) => item.taskId === task.id);
        const status = execution?.status ?? 'queued';
        return (
          <div key={column.stepId} style={{ display: 'flex', gap: 8 }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 2 }}>
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 999,
                  background: statusColor(status),
                  boxShadow: status === 'running' ? '0 0 0 4px var(--lk-run-soft)' : undefined,
                }}
              />
              <span style={{ width: 1, flex: 1, minHeight: 34, background: 'var(--lk-border)' }} />
            </div>
            <div style={{ flex: 1, minWidth: 0, border: '1px solid var(--lk-border)', borderRadius: 8, background: 'var(--lk-panel)', padding: 9 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {column.stepName}
                  </div>
                  <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {column.agentName ?? 'Sem agente'} · #{column.order}
                  </div>
                </div>
                <StatusChip status={status} />
              </div>
              {(execution?.input || execution?.output) && (
                <div
                  style={{ marginTop: 7, fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-2)', whiteSpace: 'pre-wrap', maxHeight: 86, overflow: 'auto' }}
                >
                  {execution.output ?? execution.input}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function EmptyBlock({ text }: { text: string }) {
  return (
    <div style={{ padding: 14, border: '1px dashed var(--lk-border)', borderRadius: 8, color: 'var(--lk-fg-3)', fontSize: 12, textAlign: 'center' }}>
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

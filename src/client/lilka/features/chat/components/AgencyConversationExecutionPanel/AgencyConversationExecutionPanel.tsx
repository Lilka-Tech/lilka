import { type CSSProperties, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { StatusChip } from '@/client/lilka/components/molecules/StatusChip';
import {
  displayTaskLabel,
  enrichStepRecordsWithMessages,
  mapTaskStatus,
  resolveLinkedTaskForConversation,
  resolveTaskErrorMessage,
  sortStepExecutions,
  type TaskExecutionMessageLike,
  type TaskLike,
  toShortId,
  toStartedLabel,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { LiveProgress } from '@/client/lilka/features/console/views/AgenciesView/LiveProgress';
import { HookExecutionInspection } from '@/client/lilka/features/hooks/inspection/HookExecutionInspection';
import { TaskExecutionHistory } from '@/client/lilka/features/task-workflow/components/TaskExecutionHistory';
import { isCloudExecutionTask } from '@/client/lilka/features/task-workflow/hooks/cloud-task-kanban.helpers';
import { useLiveTaskProgress } from '@/client/lilka/features/task-workflow/hooks/useLiveTaskProgress';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { t as uiText } from '@/client/lilka/i18n';
import { projectAgenciesPath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';

export interface AgencyConversationExecutionPanelProps {
  agencyId: string;
  agencyName?: string | null;
  linkedTaskId?: string | null;
  conversationTitle?: string;
  conversationCreatedAt?: string | Date;
  projectId?: string | null;
  hideKanbanLink?: boolean;
  hideHeader?: boolean;
}

const panelRootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const panelHeaderStyle: CSSProperties = {
  flexShrink: 0,
  padding: '16px 22px',
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  background: 'var(--lk-bg)',
  borderBottom: '1px solid var(--lk-border)',
};

const panelBodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  padding: '18px 22px 28px',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

export function AgencyConversationExecutionPanel({
  agencyId,
  agencyName,
  linkedTaskId,
  conversationTitle,
  conversationCreatedAt,
  projectId,
  hideKanbanLink = false,
  hideHeader = false,
}: AgencyConversationExecutionPanelProps) {
  const navigate = useNavigate();
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const {
    tasks,
    isLoading,
    retryTask,
    cancelTask,
    deleteTask,
    isActionPending,
    agencyName: kanbanAgencyName,
  } = useAgencyKanban(agencyId, {
    subscribeToVisibleTasks: true,
    projectId,
  });
  const resolvedAgencyName = agencyName ?? kanbanAgencyName ?? uiText('components.agency.0a20ba');

  const activeTask = useMemo(() => {
    return resolveLinkedTaskForConversation(
      {
        linkedTaskId,
        title: conversationTitle,
        createdAt: conversationCreatedAt,
      },
      tasks,
      resolvedAgencyName,
    );
  }, [conversationCreatedAt, conversationTitle, linkedTaskId, resolvedAgencyName, tasks]);

  const resolvedTaskId = activeTask?.id ?? linkedTaskId ?? null;

  const taskQuery = trpc.taskRouter.queryTaskByIdMetadata.useQuery(
    { id: resolvedTaskId ?? '' },
    {
      enabled: Boolean(resolvedTaskId),
      refetchInterval: false,
    },
  );

  const queryTask = (taskQuery.data as TaskLike | undefined) ?? activeTask;
  const isCloudTask = isCloudExecutionTask(queryTask);
  const isTaskLoading = Boolean(resolvedTaskId) && taskQuery.isLoading && !taskQuery.data;
  const timelineQuery = trpc.taskRouter.queryTaskExecutionTimeline.useQuery(
    { taskId: queryTask?.id ?? '', presentationOnly: true },
    { enabled: Boolean(queryTask?.id) && !isCloudTask, gcTime: 0 },
  );
  const { lines: liveProgressLines, timelineTask } = useLiveTaskProgress<TaskLike>({
    taskId: resolvedTaskId,
    enabled: Boolean(resolvedTaskId) && !isCloudTask,
    subscribe: Boolean(resolvedTaskId) && !isCloudTask,
    executionVenue: queryTask?.executionVenue,
  });
  const hydratedTask = timelineTask?.id === resolvedTaskId ? timelineTask : queryTask;
  const taskStatus = hydratedTask ? mapTaskStatus(hydratedTask.status) : null;

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, {
    staleTime: 30_000,
  });
  const agentMap = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const agent of agentsQuery.data ?? []) {
      if (typeof agent.id === 'string' && typeof agent.name === 'string') map.set(agent.id, { id: agent.id, name: agent.name });
    }
    return map;
  }, [agentsQuery.data]);

  const resolvedErrorMessage = useMemo(() => {
    if (!hydratedTask) return null;
    if (hydratedTask.status !== 'failed') return null;
    return resolveTaskErrorMessage(hydratedTask, null, agentMap as never);
  }, [agentMap, hydratedTask]);

  const timelineMessages = useMemo(() => {
    return ((timelineQuery.data as { messages?: TaskExecutionMessageLike[] } | undefined)?.messages ?? []) as TaskExecutionMessageLike[];
  }, [timelineQuery.data]);

  const historyRecords = useMemo(() => {
    const raw = hydratedTask?.stepExecutions ?? [];
    const messages = (timelineQuery.data as { messages?: unknown[] } | undefined)?.messages ?? [];
    return sortStepExecutions(enrichStepRecordsWithMessages(raw, messages as Parameters<typeof enrichStepRecordsWithMessages>[1]));
  }, [hydratedTask?.stepExecutions, timelineQuery.data]);

  if (taskQuery.error) {
    return <ExecutionPlaceholder text={taskQuery.error.message} error onRetry={() => void taskQuery.refetch()} />;
  }
  if (resolvedTaskId && taskQuery.data === null && !taskQuery.isLoading) {
    return <ExecutionPlaceholder text={uiText('chat.could.not.load.this.task.try.reloading.the.page.e8cbc0')} onRetry={() => void taskQuery.refetch()} />;
  }
  if ((isLoading || isTaskLoading) && !hydratedTask?.input && !hydratedTask?.stepExecutions?.length) {
    return <ExecutionPlaceholder text={uiText('chat.loading.agency.execution.97b2b7')} />;
  }

  if (projectId && hydratedTask && hydratedTask.projectId !== projectId) {
    return <ExecutionPlaceholder text={uiText('work.taskOutsideProject')} error />;
  }

  if (hydratedTask && hydratedTask.agencyId !== agencyId) {
    return <ExecutionPlaceholder text={uiText('chat.could.not.load.this.task.try.reloading.the.page.e8cbc0')} error />;
  }

  if (!hydratedTask || !resolvedTaskId) {
    return (
      <ExecutionPlaceholder
        text={
          linkedTaskId
            ? uiText('chat.could.not.load.this.task.try.reloading.the.page.e8cbc0')
            : uiText('chat.no.task.found.for.this.conversation.create.a.new.41b2b0')
        }
      />
    );
  }

  const canCancel = taskStatus === 'running' || taskStatus === 'queued';
  const canRetry = taskStatus === 'error' || taskStatus === 'skipped' || taskStatus === 'cancelled';

  return (
    <section style={panelRootStyle} aria-live="polite" aria-label={uiText('chat.agency.task.execution.0bfd31')}>
      {!hideHeader && (
        <div style={panelHeaderStyle}>
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  color: 'var(--lk-fg)',
                  lineHeight: 1.35,
                  overflowWrap: 'anywhere',
                }}
              >
                {displayTaskLabel(hydratedTask, resolvedAgencyName, conversationTitle)}
              </div>
              <div
                style={{
                  marginTop: 4,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                  fontSize: 10.5,
                  color: 'var(--lk-fg-3)',
                }}
              >
                <span style={{ fontFamily: 'var(--lk-ff-mono)' }}>{toShortId(hydratedTask.id)}</span>
                <span>{toStartedLabel(hydratedTask.createdAt)}</span>
                {taskStatus && <StatusChip status={taskStatus} />}
              </div>
            </div>
            <div
              style={{
                display: 'flex',
                gap: 6,
                flexWrap: 'wrap',
                alignItems: 'center',
              }}
            >
              {projectId && !hideKanbanLink && (
                <Button variant="ghost" size="sm" leftIcon={<Icon name="Grid" size="sm" />} onClick={() => navigate(projectAgenciesPath(projectId, agencyId))}>
                  {uiText('components.view.in.kanban.f5c5bc')}
                </Button>
              )}
              {canCancel && (
                <Button variant="ghost" size="sm" disabled={isActionPending} onClick={() => cancelTask(hydratedTask.id)}>
                  <Icon name="X" size="sm" /> {uiText('components.cancel.c111e0')}
                </Button>
              )}
              {canRetry && (
                <Button variant="ghost" size="sm" disabled={isActionPending} onClick={() => retryTask(hydratedTask.id)}>
                  <Icon name="Refresh" size="sm" /> {uiText('chat.run.again.d22162')}
                </Button>
              )}
              <Button variant="ghost" size="sm" disabled={isActionPending || canCancel} onClick={() => setDeleteConfirmOpen(true)}>
                <Icon name="Trash" size="sm" /> {uiText('chat.delete.8e7c13')}
              </Button>
            </div>
          </div>

          {resolvedErrorMessage && (
            <div role="alert" style={alertStyle}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>{uiText('chat.execution.interrupted.464034')}</div>
              {resolvedErrorMessage}
            </div>
          )}
        </div>
      )}

      <div style={panelBodyStyle}>
        {projectId && (
          <details>
            <summary>{uiText('hooks.inspection.title')}</summary>
            <HookExecutionInspection projectId={projectId} taskId={hydratedTask.id} />
          </details>
        )}
        {hideHeader && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
              fontSize: 11,
              color: 'var(--lk-fg-3)',
            }}
          >
            {taskStatus && <StatusChip status={taskStatus} />}
            <span>{toStartedLabel(hydratedTask.createdAt)}</span>
            <span style={{ fontFamily: 'var(--lk-ff-mono)' }}>{toShortId(hydratedTask.id)}</span>
          </div>
        )}
        {hideHeader && canCancel && (
          <Button variant="ghost" size="sm" disabled={isActionPending} onClick={() => cancelTask(hydratedTask.id)}>
            <Icon name="X" size="sm" /> {uiText('components.cancel.c111e0')}
          </Button>
        )}
        {hideHeader && resolvedErrorMessage && (
          <div role="alert" style={alertStyle}>
            {resolvedErrorMessage}
          </div>
        )}
        {(isCloudTask || hideHeader) && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div>
              <div
                style={{
                  fontSize: 10.5,
                  textTransform: 'uppercase',
                  letterSpacing: 0,
                  color: 'var(--lk-fg-4)',
                  fontWeight: 600,
                  marginBottom: 6,
                }}
              >
                Input
              </div>
              <div style={codeBlockStyle}>{hydratedTask.input || uiText('chat.no.input.recorded.for.this.step.d61a5e')}</div>
            </div>
            <div>
              <div
                style={{
                  fontSize: 10.5,
                  textTransform: 'uppercase',
                  letterSpacing: 0,
                  color: 'var(--lk-fg-4)',
                  fontWeight: 600,
                  marginBottom: 6,
                }}
              >
                Output
              </div>
              <div style={codeBlockStyle}>{hydratedTask.output || uiText('chat.no.output.recorded.for.this.step.7882f2')}</div>
            </div>
          </div>
        )}
        <TaskExecutionHistory
          initialTab={hideHeader ? 'actions' : undefined}
          records={historyRecords}
          messages={timelineMessages}
          historyError={timelineQuery.error?.message}
          originalTaskInput={hydratedTask.input}
          task={hydratedTask}
          relatedTasks={tasks}
          agencyName={resolvedAgencyName}
          liveExecution={
            isCloudTask ? undefined : (
              <LiveProgress
                lines={liveProgressLines}
                records={historyRecords.map((record) => ({
                  stepName: record.stepName,
                  parentStepId: record.parentStepId,
                }))}
                status={hydratedTask.status}
              />
            )
          }
          emptyText={
            hydratedTask.status === 'failed'
              ? uiText('chat.no.steps.were.recorded.before.the.failure.34baf1')
              : hydratedTask.status === 'running' || hydratedTask.status === 'pending'
                ? uiText('components.waiting.for.the.first.step.to.be.recorded.063433')
                : uiText('chat.no.steps.recorded.for.this.run.ea44fa')
          }
        />
      </div>
      <ConfirmDialog
        isOpen={deleteConfirmOpen}
        title={uiText('projects.delete.task.cffdf6')}
        message={uiText('chat.are.you.sure.you.want.to.delete.this.task.0a920a')}
        confirmLabel={uiText('chat.delete.8e7c13')}
        isPending={isActionPending}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={() => {
          setDeleteConfirmOpen(false);
          void (async () => {
            try {
              await deleteTask(hydratedTask.id);
              if (projectId) {
                navigate(projectAgenciesPath(projectId, agencyId));
              } else {
                navigate(-1);
              }
            } catch {
              // Keep this task view open when deletion fails so its execution details remain available.
            }
          })();
        }}
      />
    </section>
  );
}

const codeBlockStyle: CSSProperties = {
  minWidth: 0,
  minHeight: 120,
  maxHeight: 220,
  overflow: 'auto',
  whiteSpace: 'pre-wrap',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 11.5,
  lineHeight: 1.55,
  color: 'var(--lk-fg-2)',
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: 10,
};

const alertStyle: CSSProperties = {
  border: '1px solid color-mix(in oklab, var(--lk-err) 35%, var(--lk-border))',
  background: 'color-mix(in oklab, var(--lk-err) 10%, var(--lk-panel))',
  borderRadius: 8,
  padding: 12,
  fontSize: 12.5,
  lineHeight: 1.5,
  color: 'var(--lk-err)',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
};

function ExecutionPlaceholder({ text, error = false, onRetry }: { text: string; error?: boolean; onRetry?: () => void }) {
  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
    >
      <div
        style={{
          border: '1px dashed var(--lk-border)',
          borderRadius: 8,
          padding: 16,
          color: 'var(--lk-fg-3)',
          fontSize: 12.5,
          lineHeight: 1.5,
          textAlign: 'center',
          overflowWrap: 'anywhere',
          maxWidth: 420,
        }}
      >
        <p role={error ? 'alert' : 'status'}>{text}</p>
        {onRetry && (
          <Button variant="ghost" size="sm" onClick={onRetry}>
            {uiText('work.retryTaskDetails')}
          </Button>
        )}
      </div>
    </div>
  );
}

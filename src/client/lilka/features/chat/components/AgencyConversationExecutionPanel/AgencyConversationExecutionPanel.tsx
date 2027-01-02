import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { StatusChip } from '@/client/lilka/components/molecules/StatusChip';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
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
import { TaskExecutionHistory } from '@/client/lilka/features/task-workflow/components/TaskExecutionHistory';
import { isCloudExecutionTask } from '@/client/lilka/features/task-workflow/hooks/cloud-task-kanban.helpers';
import { useLiveTaskProgress } from '@/client/lilka/features/task-workflow/hooks/useLiveTaskProgress';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { t as uiText } from '@/client/lilka/i18n';
import { projectLinesPath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import styles from './AgencyConversationExecutionPanel.module.css';

export interface AgencyConversationExecutionPanelProps {
  agencyId: string;
  agencyName?: string | null;
  linkedTaskId?: string | null;
  conversationTitle?: string;
  conversationCreatedAt?: string | Date;
  projectId?: string | null;
  hideKanbanLink?: boolean;
  hideHeader?: boolean;
  onViewLine?: () => void;
  onTaskDeleted?: () => void;
}

export function AgencyConversationExecutionPanel({
  agencyId,
  agencyName,
  linkedTaskId,
  conversationTitle,
  conversationCreatedAt,
  projectId,
  hideKanbanLink = false,
  hideHeader = false,
  onViewLine,
  onTaskDeleted,
}: AgencyConversationExecutionPanelProps) {
  const navigate = useNavigate();
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const {
    tasks,
    steps,
    entryStepId,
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

  const taskQuery = trpc.taskRouter.queryTaskById.useQuery(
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

  // Refresh the full task payload whenever live status or active step advances so
  // stepExecutions and full input stay hydrated rather than overwritten by metadata summaries.
  const liveStatusSignal = timelineTask?.id === resolvedTaskId ? `${timelineTask.status}:${timelineTask.stepId ?? ''}:${timelineTask.updatedAt ?? ''}` : '';
  const refetchFullTask = taskQuery.refetch;
  useEffect(() => {
    if (!resolvedTaskId || !liveStatusSignal) return;
    void refetchFullTask();
  }, [liveStatusSignal, refetchFullTask, resolvedTaskId]);

  const hydratedTask = useMemo(() => {
    if (timelineTask?.id !== resolvedTaskId) return queryTask;
    if (!queryTask || queryTask.id !== resolvedTaskId) return timelineTask;
    const timelineHasRealSteps = Boolean(timelineTask.stepExecutions?.length);
    const timelineInput = timelineTask.input?.trim();
    const timelineHasRealInput = Boolean(timelineInput && timelineInput !== '[Full task input is available in task details]');
    return {
      ...queryTask,
      ...timelineTask,
      input: timelineHasRealInput ? timelineTask.input : queryTask.input,
      stepExecutions: timelineHasRealSteps ? timelineTask.stepExecutions : queryTask.stepExecutions,
      output: timelineTask.output ?? queryTask.output,
      terminalOutcome: timelineTask.terminalOutcome ?? queryTask.terminalOutcome,
    };
  }, [queryTask, resolvedTaskId, timelineTask]);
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
    <section
      className={styles.panelRoot}
      data-work-main={!hideHeader ? 'true' : undefined}
      data-selection-source={`Task: ${resolvedAgencyName} (${toShortId(hydratedTask.id)})`}
      data-selection-source-kind="line"
      aria-live="polite"
      aria-label={uiText('chat.agency.task.execution.0bfd31')}
    >
      {!hideHeader && (
        <div className={styles.panelHeader}>
          <div className={styles.headerRow}>
            <div className={styles.titleColumn}>
              <div className={styles.lineEyebrow}>
                <Icon name="Agency" size="sm" />
                <span>{resolvedAgencyName}</span>
              </div>
              <Text as="div" size={14} weight={600} tone="default" leading={1.35} className={styles.taskTitle}>
                {displayTaskLabel(hydratedTask, resolvedAgencyName, conversationTitle)}
              </Text>
              <Inline gap={8} align="center" wrap className={styles.metaRow}>
                <span className={styles.mono}>{toShortId(hydratedTask.id)}</span>
                <span>·</span>
                <span>{toStartedLabel(hydratedTask.createdAt)}</span>
                {taskStatus && <StatusChip status={taskStatus} />}
              </Inline>
            </div>
            <Inline gap={6} align="center" wrap className={styles.headerActions}>
              {projectId && !hideKanbanLink && (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Icon name="Agency" size="sm" />}
                  onClick={() => (onViewLine ? onViewLine() : navigate(projectLinesPath(projectId, agencyId)))}
                >
                  {uiText('lines.viewLine')}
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
            </Inline>
          </div>

          {resolvedErrorMessage && (
            <div role="alert" className={styles.alert}>
              <div className={styles.alertTitle}>{uiText('chat.execution.interrupted.464034')}</div>
              {resolvedErrorMessage}
            </div>
          )}
        </div>
      )}

      <div className={styles.panelBody}>
        {hideHeader && (
          <Inline gap={10} align="center" wrap className={styles.compactMetaRow}>
            {taskStatus && <StatusChip status={taskStatus} />}
            <span>{toStartedLabel(hydratedTask.createdAt)}</span>
            <span className={styles.mono}>{toShortId(hydratedTask.id)}</span>
          </Inline>
        )}
        {hideHeader && canCancel && (
          <Button variant="ghost" size="sm" disabled={isActionPending} onClick={() => cancelTask(hydratedTask.id)}>
            <Icon name="X" size="sm" /> {uiText('components.cancel.c111e0')}
          </Button>
        )}
        {hideHeader && resolvedErrorMessage && (
          <div role="alert" className={styles.alert}>
            {resolvedErrorMessage}
          </div>
        )}
        {(isCloudTask || hideHeader) && (
          <div className={styles.ioGrid}>
            <div>
              <Text as="div" weight={600} tone="subtle" className={styles.ioLabel}>
                Input
              </Text>
              <div className={styles.codeBlock}>{hydratedTask.input || uiText('chat.no.input.recorded.for.this.step.d61a5e')}</div>
            </div>
            <div>
              <Text as="div" weight={600} tone="subtle" className={styles.ioLabel}>
                Output
              </Text>
              <div className={styles.codeBlock}>{hydratedTask.output || uiText('chat.no.output.recorded.for.this.step.7882f2')}</div>
            </div>
          </div>
        )}
        <TaskExecutionHistory
          initialTab={hideHeader ? 'actions' : 'execution'}
          projectId={projectId}
          entryStepId={entryStepId}
          records={historyRecords}
          messages={timelineMessages}
          stationDefinitions={steps.map((step) => ({
            id: step.id,
            name: step.name,
            agentName: step.agentId ? (agentMap.get(step.agentId)?.name ?? null) : null,
            parentId: step.parentId ?? null,
            allowedNextStepIds: step.allowedNextStepIds,
            stepKind: step.stepKind ?? null,
          }))}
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
              if (onTaskDeleted) {
                onTaskDeleted();
              } else if (projectId) {
                navigate(projectLinesPath(projectId, agencyId));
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

function ExecutionPlaceholder({ text, error = false, onRetry }: { text: string; error?: boolean; onRetry?: () => void }) {
  return (
    <Inline padding={24} align="center" justify="center" className={styles.placeholderRoot}>
      <Text as="div" tone="muted" leading={1.5} className={styles.placeholderText}>
        <p role={error ? 'alert' : 'status'}>{text}</p>
        {onRetry && (
          <Button variant="ghost" size="sm" onClick={onRetry}>
            {uiText('work.retryTaskDetails')}
          </Button>
        )}
      </Text>
    </Inline>
  );
}

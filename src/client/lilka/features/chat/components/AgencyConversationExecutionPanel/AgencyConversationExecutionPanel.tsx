import { type CSSProperties, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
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
import { projectAgenciesPath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { TaskExecutionHistory } from '@/client/lilka/features/task-workflow/components/TaskExecutionHistory';
import { useLiveTaskProgress } from '@/client/lilka/features/task-workflow/hooks/useLiveTaskProgress';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { trpc } from '@/client/lilka/service';

export interface AgencyConversationExecutionPanelProps {
  agencyId: string;
  agencyName?: string | null;
  linkedTaskId?: string | null;
  conversationTitle?: string;
  conversationCreatedAt?: string | Date;
  projectId?: string | null;
  hideKanbanLink?: boolean;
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
  padding: '12px 16px',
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
  padding: '12px 16px 20px',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const sectionTitleStyle: CSSProperties = {
  fontSize: 10.5,
  textTransform: 'uppercase',
  letterSpacing: 0,
  color: 'var(--lk-fg-4)',
  fontWeight: 600,
  marginBottom: 6,
};

export function AgencyConversationExecutionPanel({
  agencyId,
  agencyName,
  linkedTaskId,
  conversationTitle,
  conversationCreatedAt,
  projectId,
  hideKanbanLink = false,
}: AgencyConversationExecutionPanelProps) {
  const navigate = useNavigate();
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
  });
  const resolvedAgencyName = agencyName ?? kanbanAgencyName ?? 'Agência';

  const activeTask = useMemo(() => {
    return resolveLinkedTaskForConversation({ linkedTaskId, title: conversationTitle, createdAt: conversationCreatedAt }, tasks, resolvedAgencyName);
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
  const isTaskLoading = Boolean(resolvedTaskId) && taskQuery.isLoading && !taskQuery.data;
  const timelineQuery = trpc.taskRouter.queryTaskExecutionTimeline.useQuery({ taskId: queryTask?.id ?? '' }, { enabled: Boolean(queryTask?.id) });
  const { lines: liveProgressLines, timelineTask } = useLiveTaskProgress<TaskLike>({
    taskId: resolvedTaskId,
    enabled: Boolean(resolvedTaskId),
    subscribe: Boolean(resolvedTaskId),
  });
  const hydratedTask = timelineTask ?? queryTask;
  const taskStatus = hydratedTask ? mapTaskStatus(hydratedTask.status) : null;

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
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

  if ((isLoading || isTaskLoading) && !hydratedTask?.input && !hydratedTask?.stepExecutions?.length) {
    return <ExecutionPlaceholder text="Carregando execução da agência..." />;
  }

  if (!hydratedTask || !resolvedTaskId) {
    return (
      <ExecutionPlaceholder
        text={
          linkedTaskId
            ? 'Não foi possível carregar os dados desta task. Tente recarregar a página ou crie uma nova task na aba Agências.'
            : 'Task não encontrada para esta conversa. Crie uma nova task na aba Agências.'
        }
      />
    );
  }

  const canCancel = taskStatus === 'running' || taskStatus === 'queued';
  const canRetry = taskStatus === 'error' || taskStatus === 'skipped';

  return (
    <section style={panelRootStyle} aria-live="polite" aria-label="Execução da task da agência">
      <div style={panelHeaderStyle}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--lk-fg)', lineHeight: 1.35, overflowWrap: 'anywhere' }}>
              {displayTaskLabel(hydratedTask, resolvedAgencyName, conversationTitle)}
            </div>
            <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
              <span style={{ fontFamily: 'var(--lk-ff-mono)' }}>{toShortId(hydratedTask.id)}</span>
              <span>{toStartedLabel(hydratedTask.createdAt)}</span>
              {taskStatus && <StatusChip status={taskStatus} />}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {projectId && !hideKanbanLink && (
              <Button variant="ghost" size="sm" leftIcon={<Icon name="Grid" size="sm" />} onClick={() => navigate(projectAgenciesPath(projectId, agencyId))}>
                Ver no kanban
              </Button>
            )}
            {canCancel && (
              <Button variant="ghost" size="sm" disabled={isActionPending} onClick={() => cancelTask(hydratedTask.id)}>
                <Icon name="X" size="sm" /> Cancelar
              </Button>
            )}
            {canRetry && (
              <Button variant="ghost" size="sm" disabled={isActionPending} onClick={() => retryTask(hydratedTask.id)}>
                <Icon name="Refresh" size="sm" /> Executar novamente
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={isActionPending || canCancel}
              onClick={async () => {
                if (window.confirm('Tem certeza que deseja excluir esta task?')) {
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
                }
              }}
            >
              <Icon name="Trash" size="sm" /> Excluir
            </Button>
          </div>
        </div>

        {resolvedErrorMessage && (
          <div role="alert" style={alertStyle}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Execução interrompida</div>
            {resolvedErrorMessage}
          </div>
        )}
      </div>

      <div style={panelBodyStyle}>
        {(liveProgressLines.length > 0 || hydratedTask.status === 'running' || hydratedTask.status === 'pending') && (
          <div>
            <div style={sectionTitleStyle}>Execução em tempo real</div>
            <LiveProgress
              lines={liveProgressLines}
              records={historyRecords.map((record) => ({ stepName: record.stepName, parentStepId: record.parentStepId }))}
            />
          </div>
        )}
        <div>
          <div style={sectionTitleStyle}>Histórico cronológico</div>
          <TaskExecutionHistory
            records={historyRecords}
            messages={timelineMessages}
            originalTaskInput={hydratedTask.input}
            task={hydratedTask}
            relatedTasks={tasks}
            agencyName={resolvedAgencyName}
            agentFinalReport={hydratedTask.agentFinalReport}
            worktreeBranch={hydratedTask.worktreeBranch}
            worktreeHeadSha={hydratedTask.worktreeHeadSha}
            worktreePersistedAt={hydratedTask.worktreePersistedAt}
            worktreeCompletionAction={hydratedTask.worktreeCompletionAction}
            useWorktree={hydratedTask.useWorktree}
            emptyText={
              hydratedTask.status === 'failed'
                ? 'Nenhum passo chegou a ser registrado antes da falha.'
                : hydratedTask.status === 'running' || hydratedTask.status === 'pending'
                  ? 'Aguardando o primeiro passo ser registrado…'
                  : 'Nenhum passo registrado para esta execução.'
            }
          />
        </div>
      </div>
    </section>
  );
}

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

function ExecutionPlaceholder({ text }: { text: string }) {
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
        {text}
      </div>
    </div>
  );
}

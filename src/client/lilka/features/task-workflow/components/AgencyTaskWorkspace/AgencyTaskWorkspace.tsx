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
import { AgentFinalReportPanel } from '@/client/lilka/features/task-workflow/components/AgentFinalReportPanel';
import { StepInspectorPanel } from '@/client/lilka/features/task-workflow/components/StepInspector';
import { TaskRelationChain } from '@/client/lilka/features/task-workflow/components/TaskRelationChain';
import { TaskWorkflowSteps } from '@/client/lilka/features/task-workflow/components/TaskWorkflowSteps';
import { useLiveTaskProgress } from '@/client/lilka/features/task-workflow/hooks/useLiveTaskProgress';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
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
  const {
    lines: progressLines,
    reset: resetProgress,
    status: progressStatus,
    errorMessage,
  } = useLiveTaskProgress({
    taskId: activeTask?.id,
    subscribe: Boolean(activeTask),
    enabled: Boolean(activeTask?.id),
  });

  const selectedStep = useMemo(() => steps.find((step) => step.id === selectedStepId) ?? null, [selectedStepId, steps]);

  return (
    <section style={rootStyle} aria-label="Tarefas da agência">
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
            {isLoading && tasks.length === 0 && <EmptyBlock text="Carregando tarefas da agência..." />}
            {!isLoading && tasks.length === 0 && <EmptyBlock text="Nenhuma tarefa criada para esta agência. Crie a primeira tarefa acima." />}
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
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Fluxo da tarefa</span>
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
                  {errorMessage ?? activeTask.stepExecutions?.find((record) => record.status === 'failed')?.output ?? 'A task falhou durante a execução.'}
                </div>
              )}
              {(progressLines.length > 0 || activeTask.status === 'running' || activeTask.status === 'pending') && (
                <LiveProgress
                  lines={progressLines}
                  records={(activeTask.stepExecutions ?? []).map((record) => ({
                    stepName: record.stepName,
                    parentStepId: record.parentStepId,
                  }))}
                />
              )}
              {progressLines.length === 0 && (activeTask.status === 'running' || activeTask.status === 'pending') && (
                <EmptyBlock text="Aguardando atividade dos agentes..." />
              )}
              {progressStatus === 'error' && activeTask.status !== 'failed' && errorMessage && <EmptyBlock text={errorMessage} />}
              <TaskRelationChain
                task={activeTask}
                relatedTasks={tasks}
                agencyName={agencyName}
                onSelectTask={(taskId) => {
                  setActiveTaskId(taskId);
                  resetProgress();
                }}
              />
              {(activeTask.useWorktree || activeTask.agentFinalReport?.trim()) && (
                <AgentFinalReportPanel
                  taskId={activeTask.id}
                  report={activeTask.agentFinalReport ?? ''}
                  worktreeBranch={activeTask.worktreeBranch}
                  worktreeHeadSha={activeTask.worktreeHeadSha}
                  worktreePersistedAt={activeTask.worktreePersistedAt}
                  worktreeCompletionAction={activeTask.worktreeCompletionAction}
                  emptyWhenMissing={Boolean(activeTask.useWorktree)}
                />
              )}
              {steps.length === 0 ? (
                <EmptyBlock text="Esta agência ainda não tem etapas no fluxo." />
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
                      order: column.order,
                      agentName: column.agentName,
                    }))}
                  activeStepId={selectedStepId}
                  onSelectStep={setSelectedStepId}
                />
              )}
            </div>
          )}
        </div>

        {selectedStep && <StepInspectorPanel step={selectedStep} onClose={() => setSelectedStepId(null)} />}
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
  const canRetry = status === 'error' || status === 'skipped';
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
        aria-label={`Selecionar tarefa ${taskLabel(task, agencyName || 'Tarefa')}`}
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
              {taskLabel(task, agencyName || 'Tarefa')}
            </div>
            <div style={{ marginTop: 5, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
              <span style={{ fontFamily: 'var(--lk-ff-mono)' }}>{toShortId(task.id)}</span>
              <span>{toStartedLabel(task.createdAt)}</span>
              {task.agencyVersionLabel && <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{task.agencyVersionLabel}</span>}
              {task.agentFinalReport?.trim() && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    padding: '1px 6px',
                    borderRadius: 999,
                    border: '1px solid color-mix(in oklab, var(--lk-accent) 35%, var(--lk-border))',
                    background: 'color-mix(in oklab, var(--lk-accent) 10%, var(--lk-panel))',
                    color: 'var(--lk-accent)',
                    fontWeight: 700,
                  }}
                >
                  <Icon name="File" size="sm" />
                  Relatório
                </span>
              )}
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
            <Button variant="ghost" size="sm" disabled={isActionPending} onClick={() => onCancel(task.id)} aria-label={`Cancelar tarefa ${toShortId(task.id)}`}>
              <Icon name="X" size="sm" /> Cancelar
            </Button>
          )}
          {canRetry && (
            <Button
              variant="ghost"
              size="sm"
              disabled={isActionPending}
              onClick={() => onRetry(task.id)}
              aria-label={`Executar tarefa novamente ${toShortId(task.id)}`}
            >
              <Icon name="Refresh" size="sm" /> Executar novamente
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

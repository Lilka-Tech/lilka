import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CopyButton } from '@/client/lilka/components/molecules/ChatMessage/CopyButton';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { Badge } from '@/client/lilka/components/ui/badge';
import { Button } from '@/client/lilka/components/ui/button';
import { cn } from '@/client/lilka/lib/utils';
import { useAutoScroll } from '@/client/lilka/hooks/useAutoScroll';
import { useConfirm } from '@/client/lilka/hooks/useConfirm';
import { trpc } from '@/client/lilka/service';
import type { StepDto } from '@/server/lilka/steps/domain/dtos/step.dto';
import type { TaskWithPosition } from '../../../../hooks/useKanbanTasks';
import type { StepProgress, ToolCallProgress } from '../../../../hooks/useTaskProgress';
import { type StepData, toStepData } from '../WorkflowBuilder/workflow-step-data';
import {
  findStepExecution,
  getChildSteps,
  getExecutableSteps,
  getTaskStepStatus,
  hasStepLiveTrace,
  type StepExecutionRecord,
} from './task-detail.helpers';

interface TaskDetailModalProps {
  task: TaskWithPosition;
  agencyId: string;
  liveSteps: Map<string, StepProgress>;
  onClose: () => void;
  onRetry: () => void;
  onDelete: () => void;
}

const STATUS_BADGE: Record<
  string,
  { variant: 'outline' | 'primary' | 'secondary' | 'error'; label: string }
> = {
  pending: { variant: 'outline', label: 'Pendente' },
  running: { variant: 'secondary', label: 'Executando' },
  completed: { variant: 'primary', label: 'Concluído' },
  failed: { variant: 'error', label: 'Falhou' },
  waiting: { variant: 'outline', label: 'Aguardando' },
};

const STEP_BORDER: Record<string, string> = {
  completed: 'border-[color-mix(in_srgb,var(--success)_30%,transparent)]',
  running:
    'border-[color-mix(in_srgb,var(--warning)_40%,transparent)] shadow-[0_0_8px_color-mix(in_srgb,var(--warning)_15%,transparent)] animate-step-pulse',
  failed: 'border-[color-mix(in_srgb,var(--error)_30%,transparent)]',
  pending: 'border-[var(--outline-variant)] opacity-50',
};

const ioLabelCls = 'mb-0.5 text-[0.65rem] uppercase tracking-wide';
const ioBlockBase =
  'flex flex-col gap-[var(--spacing-1)] rounded-sm border px-[var(--spacing-3)] py-[var(--spacing-2)]';
const ioBlockInput =
  'border-[color-mix(in_srgb,hsl(var(--accent))_24%,transparent)] bg-[color-mix(in_srgb,hsl(var(--accent))_8%,hsl(var(--surface-container-low)))]';
const ioBlockOutput =
  'border-[color-mix(in_srgb,var(--success)_24%,transparent)] bg-[color-mix(in_srgb,var(--success)_8%,hsl(var(--surface-container-low)))]';
const ioBlockError =
  'border-[color-mix(in_srgb,var(--error)_24%,transparent)] bg-[color-mix(in_srgb,var(--error)_8%,hsl(var(--surface-container-low)))]';
const ioTextCls =
  'max-h-[120px] overflow-y-auto whitespace-pre-wrap text-sm leading-[1.45] text-[var(--on-surface)]';
const runningIndicator =
  'flex items-center gap-1.5 text-xs text-[var(--warning)]';

const LiveToolCall: React.FC<{ tc: ToolCallProgress }> = ({ tc }) => {
  const [collapsed, setCollapsed] = useState(true);
  return (
    <div className="overflow-hidden rounded-sm border border-[var(--outline-variant)] bg-[hsl(var(--surface-container))] text-xs">
      <div
        className="flex cursor-pointer items-center gap-[var(--spacing-1)] bg-[hsl(var(--surface-container-low))] px-[var(--spacing-2)] py-[var(--spacing-1)] text-[var(--on-surface-variant)]"
        onClick={() => setCollapsed(!collapsed)}
      >
        <span
          className={cn(
            'text-[0.65rem] text-[var(--warning)]',
            tc.status === 'done' && 'text-[var(--success)]',
          )}
        >
          {tc.status === 'done' ? 'OK' : '...'}
        </span>
        <span className="font-medium text-[var(--on-surface)]">{tc.toolName}</span>
      </div>
      {!collapsed && (
        <div className="max-h-20 overflow-y-auto px-[var(--spacing-2)] py-[var(--spacing-1)]">
          {tc.args != null && (
            <pre className="m-0 whitespace-pre-wrap break-all text-[0.65rem] text-[var(--on-surface-variant)]">
              {JSON.stringify(tc.args, null, 2)}
            </pre>
          )}
          {tc.result != null && (
            <pre className="m-0 whitespace-pre-wrap break-all text-[0.65rem] text-[var(--on-surface-variant)]">
              {typeof tc.result === 'string' ? tc.result : JSON.stringify(tc.result, null, 2)}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};

const LiveStepProgress: React.FC<{ progress: StepProgress }> = ({ progress }) => {
  const { containerRef: textRef } = useAutoScroll([progress.text]);
  const { containerRef: reasoningRef } = useAutoScroll([progress.reasoning]);

  return (
    <div className="flex flex-col gap-[var(--spacing-2)]">
      {progress.reasoning && (
        <div
          ref={reasoningRef}
          className="max-h-[120px] overflow-y-auto whitespace-pre-wrap rounded-r-sm border-l-2 border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_8%,transparent)] px-[var(--spacing-3)] py-[var(--spacing-2)] text-xs text-[var(--on-surface-variant)]"
        >
          {progress.reasoning}
        </div>
      )}
      {progress.toolCalls.map((tc, i) => (
        <LiveToolCall key={`${tc.toolName}-${i}`} tc={tc} />
      ))}
      {progress.text && (
        <div
          ref={textRef}
          className="max-h-[150px] overflow-y-auto whitespace-pre-wrap text-xs text-[var(--on-surface)]"
        >
          {progress.text}
        </div>
      )}
    </div>
  );
};

const ParallelChildProgress: React.FC<{
  child: StepData;
  liveSteps: Map<string, StepProgress>;
  executions: StepExecutionRecord[];
  completedIds: string[];
  fallbackInput?: string;
}> = ({ child, liveSteps, executions, completedIds, fallbackInput }) => {
  const isCompleted = completedIds.includes(child.id);
  const liveProgress = liveSteps.get(child.id);
  const isRunning = !!liveProgress && liveProgress.status === 'running';
  const hasLiveTrace = hasStepLiveTrace(liveProgress);
  const execution = executions.find((e) => e.step?.id === child.id);
  const resolvedInput = execution?.input ?? fallbackInput;

  const status = isCompleted ? 'completed' : isRunning ? 'running' : 'pending';
  const parallelBorder =
    status === 'running'
      ? 'border-[color-mix(in_srgb,var(--warning)_40%,transparent)]'
      : status === 'completed'
        ? 'border-[color-mix(in_srgb,var(--success)_30%,transparent)]'
        : 'border-[var(--outline-variant)]';

  return (
    <div
      className={cn(
        'flex flex-col gap-[var(--spacing-2)] rounded-sm border bg-[hsl(var(--surface-container))] px-[var(--spacing-3)] py-[var(--spacing-2)]',
        parallelBorder,
      )}
    >
      <div className="flex items-center gap-[var(--spacing-2)]">
        <span className="shrink-0 text-xs">
          {status === 'completed' && <span style={{ color: 'var(--success)' }}>&#10003;</span>}
          {status === 'running' && <span style={{ color: 'var(--warning)' }}>&#9203;</span>}
          {status === 'pending' && (
            <span style={{ color: 'var(--on-surface-variant)' }}>&#9675;</span>
          )}
        </span>
        <span className="flex-1 text-xs font-medium text-[var(--on-surface)]">{child.name}</span>
        {isRunning && (
          <span className={runningIndicator}>
            <span className="h-1.5 w-1.5 animate-dot-blink rounded-full bg-[var(--warning)]" />
            {liveProgress?.text ? 'gerando...' : 'executando...'}
          </span>
        )}
      </div>
      {hasLiveTrace && liveProgress && <LiveStepProgress progress={liveProgress} />}
      {resolvedInput && (
        <div className={cn(ioBlockBase, ioBlockInput)}>
          <div className={cn(ioLabelCls, 'text-accent')}>Input</div>
          <div className={ioTextCls}>{resolvedInput}</div>
        </div>
      )}
      {execution?.output && (
        <div className={cn(ioBlockBase, status === 'completed' ? ioBlockOutput : ioBlockError)}>
          <div
            className={cn(
              ioLabelCls,
              status === 'completed' ? 'text-[var(--success)]' : 'text-[var(--error)]',
            )}
          >
            Output
          </div>
          <div className={ioTextCls}>{execution.output}</div>
        </div>
      )}
    </div>
  );
};

export const TaskDetailModal: React.FC<TaskDetailModalProps> = ({
  task: taskWithPos,
  agencyId,
  liveSteps,
  onClose,
  onRetry,
  onDelete,
}) => {
  const { task, displayStatus, dependencyInfo } = taskWithPos;
  const badge = STATUS_BADGE[displayStatus];
  const { confirm, dialogProps } = useConfirm();

  const [expandedSteps, setExpandedSteps] = useState<Set<string>>(new Set());
  const [autoExpandedSteps, setAutoExpandedSteps] = useState<Set<string>>(new Set());

  const isActive = task.status === 'running' || task.status === 'pending';

  const executions: unknown[] = [];
  const refetchExecutions = () => Promise.resolve();

  const { data: steps = [] } = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, {
    enabled: !!agencyId,
  });

  const allStepData = (steps as StepDto[]).map(toStepData);
  const rootSteps = getExecutableSteps(allStepData);
  const typedExecutions = executions as unknown as StepExecutionRecord[];

  const completedIds = task.completedStepIds ?? [];

  useEffect(() => {
    if (!isActive) {
      void refetchExecutions();
    }
  }, [isActive, refetchExecutions]);

  const toggleStep = (stepId: string) => {
    setExpandedSteps((prev) => {
      const next = new Set(prev);
      if (next.has(stepId)) next.delete(stepId);
      else next.add(stepId);
      return next;
    });
  };

  useEffect(() => {
    setExpandedSteps(new Set());
    setAutoExpandedSteps(new Set());
  }, [task.id]);

  const getStepStatus = (stepId: string): 'completed' | 'running' | 'failed' | 'pending' => {
    return getTaskStepStatus(
      stepId,
      rootSteps,
      allStepData,
      completedIds,
      liveSteps,
      task.status,
      typedExecutions,
    );
  };

  const getLiveProgress = (stepId: string, stepStatus: string): StepProgress | undefined => {
    if (liveSteps.has(stepId)) return liveSteps.get(stepId);
    if (stepStatus === 'running' && liveSteps.has('__current__')) {
      return liveSteps.get('__current__');
    }
    return undefined;
  };

  const getStepIcon = (status: string) => {
    switch (status) {
      case 'completed':
        return <span style={{ color: 'var(--success)' }}>&#10003;</span>;
      case 'running':
        return <span style={{ color: 'var(--warning)' }}>&#9203;</span>;
      case 'failed':
        return <span style={{ color: 'var(--error)' }}>&#10007;</span>;
      default:
        return <span style={{ color: 'var(--on-surface-variant)' }}>&#9675;</span>;
    }
  };

  const getStepExecution = (stepId: string) => findStepExecution(typedExecutions, stepId);

  const isExpandable = (stepId: string, status: string) =>
    status === 'completed' || status === 'failed' || status === 'running';

  useEffect(() => {
    const stepIdsToAutoExpand = new Set<string>();

    for (const [stepId] of liveSteps) {
      stepIdsToAutoExpand.add(stepId);
    }

    for (const step of rootSteps) {
      const children = getChildSteps(allStepData, step.id);
      if (children.length > 0 && children.some((c) => liveSteps.has(c.id))) {
        stepIdsToAutoExpand.add(step.id);
      }
    }

    if (stepIdsToAutoExpand.size === 0) return;

    const newIds = [...stepIdsToAutoExpand].filter((stepId) => !autoExpandedSteps.has(stepId));
    if (newIds.length === 0) return;

    setExpandedSteps((prev) => {
      const next = new Set(prev);
      for (const stepId of newIds) {
        next.add(stepId);
      }
      return next;
    });

    setAutoExpandedSteps((prev) => {
      const next = new Set(prev);
      for (const stepId of newIds) {
        next.add(stepId);
      }
      return next;
    });
  }, [liveSteps, rootSteps, allStepData, autoExpandedSteps]);

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-[rgba(0,0,0,0.6)]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-[90%] max-w-[600px] flex-col overflow-hidden rounded-lg border border-[var(--outline)] bg-[hsl(var(--surface-container))] shadow-[0_12px_32px_rgba(0,0,0,0.4)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--outline-variant)] p-[var(--spacing-4)]">
          <div className="flex flex-col gap-0.5">
            <span className="text-base font-semibold text-[var(--on-surface)]">
              Task #{task.id.slice(0, 8)}
            </span>
            <span className="text-xs text-[var(--on-surface-variant)]">{task.agency?.name}</span>
          </div>
          <div className="flex items-center gap-[var(--spacing-2)]">
            <Badge label={badge.label} variant={badge.variant} size="md" />
            <button
              type="button"
              className="flex cursor-pointer items-center rounded-sm border-0 bg-transparent p-[var(--spacing-1)] text-[var(--on-surface-variant)] transition-colors hover:bg-[hsl(var(--surface-container-high))]"
              onClick={onClose}
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        <div className="flex flex-1 flex-col gap-[var(--spacing-4)] overflow-y-auto p-[var(--spacing-4)]">
          <div className="flex flex-col gap-[var(--spacing-1)]">
            <span className={cn(ioLabelCls, 'text-[var(--on-surface-variant)]')}>Input</span>
            <div className="whitespace-pre-wrap rounded-sm bg-[hsl(var(--surface-container-lowest))] px-[var(--spacing-3)] py-[var(--spacing-2)] text-sm text-[var(--on-surface)]">
              {task.input}
            </div>
          </div>

          {task.output && (
            <div className="flex flex-col gap-[var(--spacing-1)]">
              <div className="flex items-center justify-between gap-[var(--spacing-2)]">
                <span className={cn(ioLabelCls, 'text-[var(--on-surface-variant)]')}>
                  Output Final
                </span>
                {task.status === 'completed' && <CopyButton text={task.output} />}
              </div>
              <div className="whitespace-pre-wrap rounded-sm border border-[color-mix(in_srgb,var(--success)_24%,transparent)] bg-[color-mix(in_srgb,var(--success)_8%,hsl(var(--surface-container-lowest)))] px-[var(--spacing-3)] py-[var(--spacing-2)] text-sm text-[var(--on-surface)]">
                {task.output}
              </div>
            </div>
          )}

          <div>
            <span className={cn(ioLabelCls, 'text-[var(--on-surface-variant)]')}>
              Progresso dos Steps
            </span>
            <div className="flex flex-col gap-[var(--spacing-2)]">
              {rootSteps.map((step) => {
                const stepStatus = getStepStatus(step.id);
                const execution = getStepExecution(step.id);
                const stepIndex = rootSteps.findIndex((rootStep) => rootStep.id === step.id);
                const children = getChildSteps(allStepData, step.id);
                const hasParallelChildren = children.length > 0;
                const liveProgress = hasParallelChildren
                  ? undefined
                  : getLiveProgress(step.id, stepStatus);
                const hasLiveTrace = hasStepLiveTrace(liveProgress);
                const isOpen = expandedSteps.has(step.id);
                const canExpand = isExpandable(step.id, stepStatus);
                const previousStepExecution =
                  stepIndex > 0 ? getStepExecution(rootSteps[stepIndex - 1].id) : undefined;
                const parallelChildrenInput =
                  execution?.input ??
                  (stepIndex === 0 ? task.input : previousStepExecution?.output);

                return (
                  <div
                    key={step.id}
                    className={cn(
                      'overflow-hidden rounded-md border',
                      STEP_BORDER[stepStatus] ?? STEP_BORDER.pending,
                    )}
                  >
                    <div
                      className="flex select-none items-center gap-[var(--spacing-2)] bg-[hsl(var(--surface-container-low))] px-[var(--spacing-3)] py-[var(--spacing-2)] transition-colors hover:bg-[hsl(var(--surface-container-high))]"
                      onClick={() => canExpand && toggleStep(step.id)}
                      style={{ cursor: canExpand ? 'pointer' : 'default' }}
                    >
                      <span className="shrink-0 text-sm">{getStepIcon(stepStatus)}</span>
                      <span className="flex-1 text-sm font-medium text-[var(--on-surface)]">
                        {step.name}
                      </span>
                      {hasParallelChildren && (
                        <span className="rounded-full bg-[color-mix(in_srgb,hsl(var(--accent))_12%,transparent)] px-1.5 py-px text-[0.6rem] uppercase tracking-wide text-accent">
                          {children.length}x paralelo
                        </span>
                      )}
                      {canExpand && (
                        <span
                          className={cn(
                            'text-xs text-[var(--on-surface-variant)] transition-transform',
                            isOpen && 'rotate-180',
                          )}
                        >
                          &#9660;
                        </span>
                      )}
                      {stepStatus === 'running' && !hasParallelChildren && (
                        <span className={runningIndicator}>
                          <span className="h-1.5 w-1.5 animate-dot-blink rounded-full bg-[var(--warning)]" />
                          {liveProgress?.text ? 'gerando...' : 'executando...'}
                        </span>
                      )}
                    </div>

                    {canExpand && isOpen && (
                      <div className="max-h-[600px] overflow-y-auto transition-[max-height]">
                        <div className="flex flex-col gap-[var(--spacing-3)] bg-[hsl(var(--surface-container-lowest))] p-[var(--spacing-3)]">
                          {hasParallelChildren && (
                            <div className="flex flex-col gap-[var(--spacing-2)]">
                              {children.map((child) => (
                                <ParallelChildProgress
                                  key={child.id}
                                  child={child}
                                  liveSteps={liveSteps}
                                  executions={typedExecutions}
                                  completedIds={completedIds}
                                  fallbackInput={parallelChildrenInput}
                                />
                              ))}
                            </div>
                          )}

                          {!hasParallelChildren && hasLiveTrace && liveProgress && (
                            <LiveStepProgress progress={liveProgress} />
                          )}

                          {!hasParallelChildren && execution?.input && (
                            <div className={cn(ioBlockBase, ioBlockInput)}>
                              <div className={cn(ioLabelCls, 'text-accent')}>Input</div>
                              <div className={ioTextCls}>{execution.input}</div>
                            </div>
                          )}
                          {!hasParallelChildren && execution?.output && (
                            <div
                              className={cn(
                                ioBlockBase,
                                stepStatus === 'failed' ? ioBlockError : ioBlockOutput,
                              )}
                            >
                              <div
                                className={cn(
                                  ioLabelCls,
                                  stepStatus === 'failed'
                                    ? 'text-[var(--error)]'
                                    : 'text-[var(--success)]',
                                )}
                              >
                                {stepStatus === 'failed' ? 'Erro' : 'Output'}
                              </div>
                              <div className={ioTextCls}>{execution.output}</div>
                            </div>
                          )}
                          {!hasParallelChildren && !execution && !liveProgress && (
                            <div className={ioTextCls}>Sem dados de execucao</div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {dependencyInfo && (
            <div className="border-t border-[var(--outline-variant)] px-[var(--spacing-3)] py-[var(--spacing-2)] text-xs text-[var(--on-surface-variant)]">
              {dependencyInfo}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-[var(--spacing-2)] border-t border-[var(--outline-variant)] px-[var(--spacing-4)] py-[var(--spacing-3)]">
          {displayStatus === 'failed' && (
            <Button variant="edit" size="sm" onClick={onRetry}>
              Retry
            </Button>
          )}
          <Button
            variant="danger"
            size="sm"
            onClick={async () => {
              const confirmed = await confirm({
                title: 'Excluir Task',
                message: 'Excluir esta task?',
                confirmLabel: 'Excluir',
              });
              if (confirmed) onDelete();
            }}
          >
            Excluir
          </Button>
        </div>
      </div>
      <ConfirmDialog {...dialogProps} />
    </div>
  );
};

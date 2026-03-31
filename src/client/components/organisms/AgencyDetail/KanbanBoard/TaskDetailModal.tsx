import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { useAutoScroll } from '../../../../hooks/useAutoScroll';
import { useConfirm } from '../../../../hooks/useConfirm';
import type { StepProgress, ToolCallProgress } from '../../../../hooks/useTaskProgress';
import { trpc } from '../../../../service';
import type { StepDto } from '@/server/modules/steps/inbound/dtos/step.dtos';
import { Badge } from '../../../atoms/Badge/Badge';
import { Button } from '../../../atoms/Button/Button';
import { Icon } from '../../../atoms/Icon/Icon';
import { CopyButton } from '../../../molecules/ChatMessage/CopyButton';
import { ConfirmDialog } from '../../../molecules/ConfirmDialog/ConfirmDialog';
import type { TaskWithPosition } from '../../../../hooks/useKanbanTasks';
import { findStepExecution, getChildSteps, getExecutableSteps, getTaskStepStatus, hasStepLiveTrace, type StepExecutionRecord } from './task-detail.helpers';
import { toStepData, type StepData } from '../WorkflowBuilder/workflow-step-data';
import './TaskDetailModal.css';

interface TaskDetailModalProps {
  task: TaskWithPosition;
  agencyId: string;
  liveSteps: Map<string, StepProgress>;
  onClose: () => void;
  onRetry: () => void;
  onDelete: () => void;
}

const STATUS_BADGE: Record<string, { variant: 'outline' | 'primary' | 'secondary' | 'error'; label: string }> = {
  pending: { variant: 'outline', label: 'Pendente' },
  running: { variant: 'secondary', label: 'Executando' },
  completed: { variant: 'primary', label: 'Concluído' },
  failed: { variant: 'error', label: 'Falhou' },
  waiting: { variant: 'outline', label: 'Aguardando' },
};

const LiveToolCall: React.FC<{ tc: ToolCallProgress }> = ({ tc }) => {
  const [collapsed, setCollapsed] = useState(true);
  return (
    <div className="step-live-tool">
      <div
        className="step-live-tool__header"
        onClick={() => setCollapsed(!collapsed)}
        style={{ cursor: 'pointer' }}
      >
        <span className={`step-live-tool__status ${tc.status === 'done' ? 'step-live-tool__status--done' : ''}`}>
          {tc.status === 'done' ? 'OK' : '...'}
        </span>
        <span className="step-live-tool__name">{tc.toolName}</span>
      </div>
      {!collapsed && (
        <div className="step-live-tool__body">
          {tc.args != null && <pre>{JSON.stringify(tc.args, null, 2)}</pre>}
          {tc.result != null && <pre>{typeof tc.result === 'string' ? tc.result : JSON.stringify(tc.result, null, 2)}</pre>}
        </div>
      )}
    </div>
  );
};

const LiveStepProgress: React.FC<{ progress: StepProgress }> = ({ progress }) => {
  const { containerRef: textRef } = useAutoScroll([progress.text]);
  const { containerRef: reasoningRef } = useAutoScroll([progress.reasoning]);

  return (
    <div className="step-live-progress">
      {progress.reasoning && (
        <div ref={reasoningRef} className="step-live-reasoning">
          {progress.reasoning}
        </div>
      )}
      {progress.toolCalls.map((tc, i) => (
        <LiveToolCall key={`${tc.toolName}-${i}`} tc={tc} />
      ))}
      {progress.text && (
        <div ref={textRef} className="step-live-text">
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

  return (
    <div className={`parallel-child parallel-child--${status}`}>
      <div className="parallel-child__header">
        <span className="parallel-child__icon">
          {status === 'completed' && <span style={{ color: 'var(--success)' }}>&#10003;</span>}
          {status === 'running' && <span style={{ color: 'var(--warning)' }}>&#9203;</span>}
          {status === 'pending' && <span style={{ color: 'var(--on-surface-variant)' }}>&#9675;</span>}
        </span>
        <span className="parallel-child__name">{child.name}</span>
        {isRunning && (
          <span className="step-running-indicator">
            <span className="step-running-dot" />
            {liveProgress?.text ? 'gerando...' : 'executando...'}
          </span>
        )}
      </div>
      {hasLiveTrace && liveProgress && <LiveStepProgress progress={liveProgress} />}
      {resolvedInput && (
        <div className="step-io-block step-io-block--input">
          <div className="step-io-label step-io-label--input">Input</div>
          <div className="step-io-text">{resolvedInput}</div>
        </div>
      )}
      {execution?.output && (
        <div className="step-io-block step-io-block--output">
          <div className={`step-io-label ${status === 'completed' ? 'step-io-label--output' : 'step-io-label--error'}`}>
            Output
          </div>
          <div className="step-io-text">{execution.output}</div>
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

  // Execution records were removed in the unified task model refactor.
  // Step-level execution data now comes from task progress events.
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
    // If there's a fallback entry and this step is the running one, use it
    if (stepStatus === 'running' && liveSteps.has('__current__')) {
      return liveSteps.get('__current__');
    }
    return undefined;
  };

  const getStepIcon = (status: string) => {
    switch (status) {
      case 'completed': return <span style={{ color: 'var(--success)' }}>&#10003;</span>;
      case 'running': return <span style={{ color: 'var(--warning)' }}>&#9203;</span>;
      case 'failed': return <span style={{ color: 'var(--error)' }}>&#10007;</span>;
      default: return <span style={{ color: 'var(--on-surface-variant)' }}>&#9675;</span>;
    }
  };

  const getStepExecution = (stepId: string) => {
    return findStepExecution(typedExecutions, stepId);
  };

  const isExpandable = (stepId: string, status: string) => {
    return status === 'completed' || status === 'failed' || status === 'running';
  };

  // Auto-expand each running step only once. After the user collapses it, keep it collapsed.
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
    <div className="task-detail-overlay" onClick={onClose}>
      <div className="task-detail-content" onClick={(e) => e.stopPropagation()}>
        <div className="task-detail-header">
          <div className="task-detail-header__info">
            <span className="task-detail-header__title">Task #{task.id.slice(0, 8)}</span>
            <span className="task-detail-header__subtitle">{task.agency?.name}</span>
          </div>
          <div className="task-detail-header__actions">
            <Badge label={badge.label} variant={badge.variant} size="md" />
            <button type="button" className="task-detail-close" onClick={onClose}>
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        <div className="task-detail-body">
          <div className="task-detail-stats">
            <div className="task-detail-stat">
              <span className="task-detail-stat-label">Tokens Totais</span>
              <span className="task-detail-stat-value">{task.totalTokens?.toLocaleString() || 0}</span>
            </div>
            <div className="task-detail-stat">
              <span className="task-detail-stat-label">Prompt Tokens</span>
              <span className="task-detail-stat-value">{task.promptTokens?.toLocaleString() || 0}</span>
            </div>
            <div className="task-detail-stat">
              <span className="task-detail-stat-label">Completion Tokens</span>
              <span className="task-detail-stat-value">{task.completionTokens?.toLocaleString() || 0}</span>
            </div>
            <div className="task-detail-stat">
              <span className="task-detail-stat-label">Custo Total</span>
              <span className="task-detail-stat-value">${(task.totalCost || 0).toFixed(6)}</span>
            </div>
          </div>

          <div className="task-detail-input-section">
            <span className="task-detail-label">Input</span>
            <div className="task-detail-input-text">{task.input}</div>
          </div>

          {task.output && (
            <div className="task-detail-input-section">
              <div className="task-detail-output-header">
                <span className="task-detail-label">Output Final</span>
                {task.status === 'completed' && <CopyButton text={task.output} />}
              </div>
              <div className="task-detail-output-text">{task.output}</div>
            </div>
          )}

          <div>
            <span className="task-detail-label">Progresso dos Steps</span>
            <div className="step-accordion">
              {rootSteps.map((step) => {
                const stepStatus = getStepStatus(step.id);
                const execution = getStepExecution(step.id);
                const stepIndex = rootSteps.findIndex((rootStep) => rootStep.id === step.id);
                const children = getChildSteps(allStepData, step.id);
                const hasParallelChildren = children.length > 0;
                const liveProgress = hasParallelChildren ? undefined : getLiveProgress(step.id, stepStatus);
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
                    className={`step-accordion-item step-accordion-item--${stepStatus}`}
                  >
                    <div
                      className="step-accordion-header"
                      onClick={() => canExpand && toggleStep(step.id)}
                      style={{ cursor: canExpand ? 'pointer' : 'default' }}
                    >
                      <span className="step-accordion-header__icon">
                        {getStepIcon(stepStatus)}
                      </span>
                      <span className="step-accordion-header__name">{step.name}</span>
                      {hasParallelChildren && (
                        <span className="step-accordion-header__parallel-badge">
                          {children.length}x paralelo
                        </span>
                      )}
                      {canExpand && (
                        <span className={`step-accordion-header__chevron ${isOpen ? 'step-accordion-header__chevron--open' : ''}`}>
                          &#9660;
                        </span>
                      )}
                      {stepStatus === 'running' && !hasParallelChildren && (
                        <span className="step-running-indicator">
                          <span className="step-running-dot" />
                          {liveProgress?.text ? 'gerando...' : 'executando...'}
                        </span>
                      )}
                    </div>

                    {canExpand && isOpen && (
                      <div className="step-accordion-body step-accordion-body--open">
                        <div className="step-accordion-body__content">
                          {/* Parallel children: show each child's progress separately */}
                          {hasParallelChildren && (
                            <div className="parallel-children">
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

                          {/* Live progress for running leaf step */}
                          {!hasParallelChildren && hasLiveTrace && liveProgress && (
                            <LiveStepProgress progress={liveProgress} />
                          )}

                          {/* Completed execution data */}
                          {!hasParallelChildren && execution?.input && (
                            <div className="step-io-block step-io-block--input">
                              <div className="step-io-label step-io-label--input">Input</div>
                              <div className="step-io-text">{execution.input}</div>
                            </div>
                          )}
                          {!hasParallelChildren && execution?.output && (
                            <div className={`step-io-block ${stepStatus === 'failed' ? 'step-io-block--error' : 'step-io-block--output'}`}>
                              <div className={`step-io-label ${stepStatus === 'failed' ? 'step-io-label--error' : 'step-io-label--output'}`}>
                                {stepStatus === 'failed' ? 'Erro' : 'Output'}
                              </div>
                              <div className="step-io-text">{execution.output}</div>
                            </div>
                          )}
                          {!hasParallelChildren && !execution && !liveProgress && (
                            <div className="step-io-text">Sem dados de execucao</div>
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
            <div className="task-detail-dependencies">{dependencyInfo}</div>
          )}
        </div>

        <div className="task-detail-footer">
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

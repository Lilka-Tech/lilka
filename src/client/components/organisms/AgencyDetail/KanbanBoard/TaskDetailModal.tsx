import type React from 'react';
import { useState } from 'react';
import { trpc } from '../../../../service';
import { Badge } from '../../../atoms/Badge/Badge';
import { Button } from '../../../atoms/Button/Button';
import { Icon } from '../../../atoms/Icon/Icon';
import type { TaskWithPosition } from '../../../../hooks/useKanbanTasks';
import './TaskDetailModal.css';

interface TaskDetailModalProps {
  task: TaskWithPosition;
  agencyId: string;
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

export const TaskDetailModal: React.FC<TaskDetailModalProps> = ({
  task: taskWithPos,
  agencyId,
  onClose,
  onRetry,
  onDelete,
}) => {
  const { task, displayStatus, dependencyInfo } = taskWithPos;
  const badge = STATUS_BADGE[displayStatus];

  const [expandedSteps, setExpandedSteps] = useState<Set<string>>(new Set());

  const { data: executions = [] } = trpc.executionRouter.queryExecutionsByTask.useQuery(
    { taskId: task.id },
    { enabled: !!task.id },
  );

  const { data: steps = [] } = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, {
    enabled: !!agencyId,
  });

  const rootSteps = (steps as any[])
    .filter((s: any) => !s.parentId)
    .sort((a: any, b: any) => a.order - b.order);

  const completedIds = task.completedStepIds ?? [];

  const toggleStep = (stepId: string) => {
    setExpandedSteps((prev) => {
      const next = new Set(prev);
      if (next.has(stepId)) next.delete(stepId);
      else next.add(stepId);
      return next;
    });
  };

  const getStepStatus = (stepId: string): 'completed' | 'running' | 'failed' | 'pending' => {
    if (completedIds.includes(stepId)) return 'completed';
    const stepIdx = rootSteps.findIndex((s: any) => s.id === stepId);
    const currentIdx = completedIds.length;
    if (stepIdx === currentIdx && task.status === 'running') return 'running';
    if (stepIdx === currentIdx && task.status === 'failed') return 'failed';
    return 'pending';
  };

  const getStepIcon = (status: string) => {
    switch (status) {
      case 'completed': return <span style={{ color: 'var(--success)' }}>✓</span>;
      case 'running': return <span style={{ color: 'var(--warning)' }}>⏳</span>;
      case 'failed': return <span style={{ color: 'var(--error)' }}>✗</span>;
      default: return <span style={{ color: 'var(--on-surface-variant)' }}>○</span>;
    }
  };

  const getStepExecution = (stepId: string) => {
    return (executions as any[]).find((e: any) => e.step?.id === stepId);
  };

  const isExpandable = (status: string) => status === 'completed' || status === 'failed';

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
          <div className="task-detail-input-section">
            <span className="task-detail-label">Input</span>
            <div className="task-detail-input-text">{task.input}</div>
          </div>

          <div>
            <span className="task-detail-label">Progresso dos Steps</span>
            <div className="step-accordion">
              {rootSteps.map((step: any) => {
                const stepStatus = getStepStatus(step.id);
                const execution = getStepExecution(step.id);
                const isOpen = expandedSteps.has(step.id);
                const canExpand = isExpandable(stepStatus);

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
                      {canExpand && (
                        <span className={`step-accordion-header__chevron ${isOpen ? 'step-accordion-header__chevron--open' : ''}`}>
                          ▼
                        </span>
                      )}
                      {stepStatus === 'running' && (
                        <span style={{ color: 'var(--warning)', fontSize: 'var(--text-xs)' }}>
                          executando...
                        </span>
                      )}
                    </div>

                    {canExpand && (
                      <div className={`step-accordion-body ${isOpen ? 'step-accordion-body--open' : ''}`}>
                        <div className="step-accordion-body__content">
                          {execution?.input && (
                            <div>
                              <div className="step-io-label step-io-label--input">Input</div>
                              <div className="step-io-text">{execution.input}</div>
                            </div>
                          )}
                          {execution?.output && (
                            <div>
                              <div className={`step-io-label ${stepStatus === 'failed' ? 'step-io-label--error' : 'step-io-label--output'}`}>
                                {stepStatus === 'failed' ? 'Erro' : 'Output'}
                              </div>
                              <div className="step-io-text">{execution.output}</div>
                            </div>
                          )}
                          {!execution && (
                            <div className="step-io-text">Sem dados de execução</div>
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
            onClick={() => {
              if (confirm('Excluir esta task?')) onDelete();
            }}
          >
            Excluir
          </Button>
        </div>
      </div>
    </div>
  );
};

import type React from 'react';
import { Badge } from '@/client/shared/components/atoms/Badge';
import { Button } from '@/client/shared/components/atoms/Button';
import type { TaskWithPosition } from '../../../../hooks/useKanbanTasks';

interface TaskCardProps {
  data: TaskWithPosition;
  onClick: () => void;
  onRetry?: () => void;
}

const STATUS_BADGE: Record<
  TaskWithPosition['displayStatus'],
  { variant: 'outline' | 'primary' | 'secondary' | 'error'; label: string }
> = {
  pending: { variant: 'outline', label: 'Pendente' },
  running: { variant: 'secondary', label: 'Executando' },
  completed: { variant: 'primary', label: 'Concluído' },
  failed: { variant: 'error', label: 'Falhou' },
  waiting: { variant: 'outline', label: 'Aguardando' },
};

export const TaskCard: React.FC<TaskCardProps> = ({ data, onClick, onRetry }) => {
  const { task, displayStatus, dependencyInfo } = data;
  const badge = STATUS_BADGE[displayStatus];

  return (
    <div
      className={`task-card task-card--${displayStatus} task-card-enter`}
      onClick={onClick}
    >
      <div className="task-card-header">
        <span className="task-card-id">#{task.id.slice(0, 8)}</span>
        <Badge label={badge.label} variant={badge.variant} size="sm" />
      </div>

      <div className="task-card-body">{task.input}</div>

      {(dependencyInfo || displayStatus === 'failed') && (
        <div className="task-card-footer">
          {dependencyInfo && (
            <span className="task-card-dependency">{dependencyInfo}</span>
          )}
          {displayStatus === 'failed' && onRetry && (
            <Button
              variant="edit"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onRetry();
              }}
            >
              Retry
            </Button>
          )}
        </div>
      )}
    </div>
  );
};

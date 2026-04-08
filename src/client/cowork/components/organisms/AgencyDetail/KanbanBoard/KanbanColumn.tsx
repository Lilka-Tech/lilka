import type React from 'react';
import { Badge } from '@/client/shared/components/atoms/Badge';
import type { KanbanColumnData, TaskWithPosition } from '../../../../hooks/useKanbanTasks';
import { TaskCard } from './TaskCard';

interface KanbanColumnProps {
  column: KanbanColumnData;
  headerAction?: React.ReactNode;
  onTaskClick: (task: TaskWithPosition) => void;
  onRetry: (taskId: string) => void;
}

export const KanbanColumn: React.FC<KanbanColumnProps> = ({
  column,
  headerAction,
  onTaskClick,
  onRetry,
}) => {
  return (
    <div className="kanban-column">
      <div className="kanban-column-header">
        <span className="kanban-column-header__name">{column.step.name}</span>
        <div className="kanban-column-header__actions">
          <Badge label={String(column.tasks.length)} variant="outline" size="sm" />
          {headerAction}
        </div>
      </div>

      <div className="kanban-column-body">
        {column.tasks.length === 0 ? (
          <div className="kanban-column-empty">Nenhuma task</div>
        ) : (
          column.tasks.map((t) => (
            <TaskCard
              key={t.task.id}
              data={t}
              onClick={() => onTaskClick(t)}
              onRetry={
                t.displayStatus === 'failed'
                  ? () => onRetry(t.task.id)
                  : undefined
              }
            />
          ))
        )}
      </div>
    </div>
  );
};

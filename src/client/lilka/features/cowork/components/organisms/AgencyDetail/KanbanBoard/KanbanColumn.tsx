import type React from 'react';
import { Badge } from '@/client/lilka/components/ui/badge';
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
    <div className="flex max-h-full min-w-[260px] max-w-[300px] shrink-0 flex-col rounded-lg bg-[hsl(var(--surface-container-low))] p-[var(--spacing-3)]">
      <div className="flex shrink-0 items-center justify-between border-b-2 border-accent pb-[var(--spacing-2)] mb-[var(--spacing-2)]">
        <span className="text-sm font-semibold text-[var(--on-surface)]">{column.step.name}</span>
        <div className="flex items-center gap-[var(--spacing-2)]">
          <Badge label={String(column.tasks.length)} variant="outline" size="sm" />
          {headerAction}
        </div>
      </div>

      <div className="flex flex-1 min-h-0 flex-col gap-[var(--spacing-2)] overflow-y-auto [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[hsl(var(--surface-container-highest))]">
        {column.tasks.length === 0 ? (
          <div className="px-[var(--spacing-2)] py-[var(--spacing-6)] text-center text-xs text-[var(--on-surface-variant)]">
            Nenhuma task
          </div>
        ) : (
          column.tasks.map((t) => (
            <TaskCard
              key={t.task.id}
              data={t}
              onClick={() => onTaskClick(t)}
              onRetry={t.displayStatus === 'failed' ? () => onRetry(t.task.id) : undefined}
            />
          ))
        )}
      </div>
    </div>
  );
};

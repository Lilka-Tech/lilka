import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Button } from '@/client/lilka/components/ui/button';
import { Input } from '@/client/lilka/components/ui/input';
import { useKanbanTasks } from '../../../../hooks/useKanbanTasks';
import { useTaskProgress } from '../../../../hooks/useTaskProgress';
import { CreateTaskModal } from './CreateTaskModal';
import { KanbanColumn } from './KanbanColumn';
import { TaskDetailModal } from './TaskDetailModal';

interface KanbanBoardProps {
  agencyId: string;
}

export const KanbanBoard: React.FC<KanbanBoardProps> = ({ agencyId }) => {
  const kanban = useKanbanTasks(agencyId);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const selectedTask = useMemo(() => {
    if (!selectedTaskId) return null;

    for (const col of kanban.columns) {
      for (const t of col.tasks) {
        if (t.task.id === selectedTaskId) return t;
      }
    }

    return null;
  }, [kanban.columns, selectedTaskId]);

  const liveTaskId = useMemo(() => {
    if (!selectedTask) return '';

    return selectedTask.task.status === 'running' || selectedTask.task.status === 'pending'
      ? selectedTask.task.id
      : '';
  }, [selectedTask]);

  const { steps: liveSteps } = useTaskProgress(liveTaskId, !!liveTaskId);
  const selectedTaskLiveSteps = useMemo(
    () => (liveTaskId ? liveSteps : new Map()),
    [liveSteps, liveTaskId],
  );

  useEffect(() => {
    if (selectedTaskId && !selectedTask) {
      setSelectedTaskId(null);
    }
  }, [selectedTask, selectedTaskId]);

  if (kanban.isLoading) {
    return (
      <div className="flex flex-1 flex-col min-h-0">
        <Typography variant="body" color="surface-variant">
          Carregando...
        </Typography>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col min-h-0">
      <div className="mb-[var(--spacing-4)] flex shrink-0 items-center justify-between gap-[var(--spacing-3)] [&_.lilka-input]:max-w-[280px]">
        <Input
          placeholder="Buscar tasks..."
          value={kanban.searchText}
          onChange={(e) => kanban.setSearchText(e.target.value)}
        />
      </div>

      <div className="flex flex-1 min-h-0 gap-[var(--spacing-3)] overflow-x-auto overflow-y-hidden pb-[var(--spacing-2)] [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[hsl(var(--surface-container-highest))]">
        {kanban.columns.map((col) => (
          <KanbanColumn
            key={col.step.id}
            column={col}
            headerAction={
              col.step.id === '__fila__' ? (
                <Button variant="primary" size="sm" onClick={() => setIsCreateOpen(true)}>
                  + Nova Task
                </Button>
              ) : undefined
            }
            onTaskClick={(task) => setSelectedTaskId(task.task.id)}
            onRetry={kanban.retryTask}
          />
        ))}
      </div>

      {selectedTask && (
        <TaskDetailModal
          task={selectedTask}
          agencyId={agencyId}
          liveSteps={selectedTaskLiveSteps}
          onClose={() => setSelectedTaskId(null)}
          onRetry={() => {
            kanban.retryTask(selectedTask.task.id);
            setSelectedTaskId(null);
          }}
          onDelete={() => {
            kanban.deleteTask(selectedTask.task.id);
            setSelectedTaskId(null);
          }}
        />
      )}

      {isCreateOpen && (
        <CreateTaskModal
          agencyId={agencyId}
          steps={kanban.rootSteps}
          tasks={kanban.allTasks}
          isCreating={kanban.isCreating}
          onCreate={async (input) => {
            await kanban.createTask(input);
            setIsCreateOpen(false);
          }}
          onClose={() => setIsCreateOpen(false)}
        />
      )}
    </div>
  );
};

import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/shared/components/atoms/Button';
import { Input } from '@/client/shared/components/atoms/Input';
import { Typography } from '@/client/shared/components/atoms/Typography';
import { useKanbanTasks } from '../../../../hooks/useKanbanTasks';
import { useTaskProgress } from '../../../../hooks/useTaskProgress';
import { KanbanColumn } from './KanbanColumn';
import { TaskDetailModal } from './TaskDetailModal';
import { CreateTaskModal } from './CreateTaskModal';
import './KanbanBoard.css';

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
      <div className="kanban-board">
        <Typography variant="body" color="surface-variant">
          Carregando...
        </Typography>
      </div>
    );
  }

  return (
    <div className="kanban-board">
      <div className="kanban-header">
        <Input
          placeholder="Buscar tasks..."
          value={kanban.searchText}
          onChange={(e) => kanban.setSearchText(e.target.value)}
        />
      </div>

      <div className="kanban-columns">
        {kanban.columns.map((col) => (
          <KanbanColumn
            key={col.step.id}
            column={col}
            headerAction={
              col.step.id === '__fila__' ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setIsCreateOpen(true)}
                >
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

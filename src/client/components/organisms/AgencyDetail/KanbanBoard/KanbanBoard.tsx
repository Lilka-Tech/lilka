import type React from 'react';
import { useState } from 'react';
import { Button } from '../../../atoms/Button/Button';
import { Input } from '../../../atoms/Input/Input';
import { Typography } from '../../../atoms/Typography/Typography';
import { useKanbanTasks, type TaskWithPosition } from '../../../../hooks/useKanbanTasks';
import { KanbanColumn } from './KanbanColumn';
import { TaskDetailModal } from './TaskDetailModal';
import { CreateTaskModal } from './CreateTaskModal';
import './KanbanBoard.css';

interface KanbanBoardProps {
  agencyId: string;
}

export const KanbanBoard: React.FC<KanbanBoardProps> = ({ agencyId }) => {
  const kanban = useKanbanTasks(agencyId);
  const [selectedTask, setSelectedTask] = useState<TaskWithPosition | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);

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
        <Button
          variant="primary"
          size="sm"
          onClick={() => setIsCreateOpen(true)}
        >
          + Nova Task
        </Button>
      </div>

      <div className="kanban-columns">
        {kanban.columns.map((col) => (
          <KanbanColumn
            key={col.step.id}
            column={col}
            onTaskClick={setSelectedTask}
            onRetry={kanban.retryTask}
          />
        ))}
      </div>

      {selectedTask && (
        <TaskDetailModal
          task={selectedTask}
          agencyId={agencyId}
          onClose={() => setSelectedTask(null)}
          onRetry={() => {
            kanban.retryTask(selectedTask.task.id);
            setSelectedTask(null);
          }}
          onDelete={() => {
            kanban.deleteTask(selectedTask.task.id);
            setSelectedTask(null);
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

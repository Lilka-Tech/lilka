import type React from 'react';
import { useState } from 'react';
import { trpc } from '../../../service';
import { Badge } from '../../atoms/Badge/Badge';
import { Button } from '../../atoms/Button/Button';
import { Input } from '../../atoms/Input/Input';
import { Select } from '../../atoms/Select/Select';
import { Typography } from '../../atoms/Typography/Typography';
import { Card } from '../../molecules/Card/Card';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { TabItem } from '../../molecules/TabItem/TabItem';
import './TasksDashboard.css';

type StatusFilter = 'all' | 'pending' | 'running' | 'completed' | 'failed';

const STATUS_BADGE: Record<
  string,
  { label: string; variant: 'primary' | 'secondary' | 'error' | 'outline' }
> = {
  pending: { label: 'Pendente', variant: 'outline' },
  running: { label: 'Executando', variant: 'primary' },
  completed: { label: 'Concluído', variant: 'secondary' },
  failed: { label: 'Falhou', variant: 'error' },
};

export const TasksDashboard: React.FC = () => {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTask, setNewTask] = useState({
    agencyId: '',
    input: '',
    targetStepId: '',
    dependsOnTaskId: '',
  });

  const allQuery = trpc.tasksRouter.queryTasks.useQuery(undefined, { enabled: filter === 'all' });
  const statusQuery = trpc.tasksRouter.queryTasksByStatus.useQuery(
    filter as 'pending' | 'running' | 'completed' | 'failed',
    { enabled: filter !== 'all' },
  );

  const query = filter === 'all' ? allQuery : statusQuery;
  const tasks = query.data || [];

  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();
  const utils = trpc.useUtils();

  const createTasks = trpc.tasksRouter.createTasks.useMutation({
    onSuccess: () => {
      utils.tasksRouter.queryTasks.invalidate();
      utils.tasksRouter.queryTasksByStatus.invalidate();
      setShowCreateForm(false);
      setNewTask({ agencyId: '', input: '', targetStepId: '', dependsOnTaskId: '' });
    },
  });

  const deleteTask = trpc.tasksRouter.deleteTask.useMutation({
    onSuccess: () => {
      utils.tasksRouter.queryTasks.invalidate();
      utils.tasksRouter.queryTasksByStatus.invalidate();
    },
  });

  const handleCreate = () => {
    if (!newTask.agencyId || !newTask.input) return;
    createTasks.mutate([
      {
        agencyId: newTask.agencyId,
        input: newTask.input,
        targetStepId: newTask.targetStepId || undefined,
        dependsOnTaskId: newTask.dependsOnTaskId || undefined,
      },
    ]);
  };

  const handleDelete = (taskId: string) => {
    if (confirm('Excluir esta task?')) {
      deleteTask.mutate(taskId);
    }
  };

  return (
    <div className="lilka-tasks-dashboard">
      <PanelHeader title="Tasks" icon="folder" />
      <div className="tasks-content">
        <div className="tasks-header-actions">
          <Typography variant="body" color="surface-variant">
            Gerencie e monitore as tasks de execução.
          </Typography>
          <Button variant="primary" onClick={() => setShowCreateForm(!showCreateForm)}>
            {showCreateForm ? 'Cancelar' : 'Nova Task'}
          </Button>
        </div>

        {showCreateForm && (
          <div className="task-create-form">
            <div className="task-form-row">
              <span className="task-form-label">Agência</span>
              <Select
                fullWidth
                value={newTask.agencyId}
                onChange={(e) => setNewTask((p) => ({ ...p, agencyId: e.target.value }))}
              >
                <option value="">Selecione...</option>
                {agencies?.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="task-form-row">
              <span className="task-form-label">Input</span>
              <Input
                fullWidth
                value={newTask.input}
                onChange={(e) => setNewTask((p) => ({ ...p, input: e.target.value }))}
              />
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={handleCreate}
              disabled={!newTask.agencyId || !newTask.input || createTasks.isPending}
            >
              Criar Task
            </Button>
          </div>
        )}

        <div className="tasks-filters">
          <TabItem label="Todas" active={filter === 'all'} onClick={() => setFilter('all')} />
          <TabItem
            label="Pendentes"
            active={filter === 'pending'}
            onClick={() => setFilter('pending')}
          />
          <TabItem
            label="Executando"
            active={filter === 'running'}
            onClick={() => setFilter('running')}
          />
          <TabItem
            label="Concluídas"
            active={filter === 'completed'}
            onClick={() => setFilter('completed')}
          />
          <TabItem
            label="Falhas"
            active={filter === 'failed'}
            onClick={() => setFilter('failed')}
          />
        </div>

        <div className="tasks-list">
          {query.isLoading ? (
            <Typography variant="body" color="surface-variant">
              Carregando tasks...
            </Typography>
          ) : query.error ? (
            <Typography variant="body" color="error">
              Erro: {query.error.message}
            </Typography>
          ) : tasks.length === 0 ? (
            <Typography variant="body" color="surface-variant">
              Nenhuma task encontrada.
            </Typography>
          ) : (
            tasks.map((task: any) => {
              const badge = STATUS_BADGE[task.status] || {
                label: task.status,
                variant: 'outline' as const,
              };
              return (
                <Card key={task.id} variant="outlined" className="task-card">
                  <div className="task-card-header">
                    <Badge label={badge.label} variant={badge.variant} size="sm" />
                    <Typography variant="label" color="surface-variant">
                      {new Date(task.createdAt).toLocaleString()}
                    </Typography>
                  </div>
                  <Typography variant="body">
                    {task.input?.length > 100 ? `${task.input.substring(0, 100)}...` : task.input}
                  </Typography>
                  <div className="task-card-footer">
                    <Button variant="ghost" size="sm" onClick={() => handleDelete(task.id)}>
                      Excluir
                    </Button>
                  </div>
                </Card>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

import type React from 'react';
import { useState } from 'react';
import { Badge } from '@/client/lilka/components/atoms/Badge';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Input } from '@/client/lilka/components/atoms/Input';
import { Select } from '@/client/lilka/components/atoms/Select';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { useConfirm } from '@/client/lilka/hooks/useConfirm';
import { trpc } from '@/client/lilka/service';
import type { TaskData } from '../../../hooks/useKanbanTasks';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { TabItem } from '../../molecules/TabItem/TabItem';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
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
  const { confirm, dialogProps } = useConfirm();
  const { setActivePanel, setSelectedAgencyId } = useWorkspace();
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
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
  const tasks = (query.data || []) as unknown as TaskData[];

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
        type: 'agency' as const,
        agencyId: newTask.agencyId,
        input: newTask.input,
        targetStepId: newTask.targetStepId || undefined,
        dependsOnTaskId: newTask.dependsOnTaskId || undefined,
      },
    ]);
  };

  const handleDelete = async (taskId: string) => {
    const confirmed = await confirm({
      title: 'Excluir Task',
      message: 'Excluir esta task?',
      confirmLabel: 'Excluir',
    });
    if (confirmed) deleteTask.mutate(taskId);
  };

  return (
    <div className="lilka-tasks-dashboard">
      <PanelHeader
        title="Tasks"
        icon="list-checks"
        onActionClick={() => setShowCreateForm(!showCreateForm)}
        actionLabel={showCreateForm ? 'Cancelar' : 'Nova Task'}
      >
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
        <TabItem label="Falhas" active={filter === 'failed'} onClick={() => setFilter('failed')} />
      </PanelHeader>

      <div className="tasks-content">
        <FormField
          placeholder="Buscar task..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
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
            <div className="dashboard-empty-state">
              <Icon name="list-checks" size={48} className="empty-state-icon" />
              <Typography variant="body" color="surface-variant">
                Nenhuma task encontrada.
              </Typography>
              <Typography variant="label" color="surface-variant">
                {filter !== 'all'
                  ? `Nenhuma task com status '${STATUS_BADGE[filter]?.label || filter}'.`
                  : 'Crie uma nova task para começar.'}
              </Typography>
            </div>
          ) : (
            tasks
              .filter((task) => {
                if (!search.trim()) return true;
                const q = search.toLowerCase();
                const agencyName = task.agency?.name || '';
                return (
                  task.input?.toLowerCase().includes(q) || agencyName.toLowerCase().includes(q)
                );
              })
              .map((task) => {
                const badge = STATUS_BADGE[task.status] || {
                  label: task.status,
                  variant: 'outline' as const,
                };
                const agencyName = task.agency?.name || 'Agência desconhecida';
                const completedSteps = task.completedStepIds ?? [];
                const completedCount = Array.isArray(completedSteps)
                  ? completedSteps.filter(Boolean).length
                  : String(completedSteps).split(',').filter(Boolean).length;
                return (
                  <Card
                    key={task.id}
                    variant="outlined"
                    className="task-card"
                    onClick={() => {
                      if (task.agency?.id) {
                        setSelectedAgencyId(task.agency.id);
                        setActivePanel('AGENCY_DETAIL');
                      }
                    }}
                  >
                    <div className="task-card-header">
                      <div className="task-card-header-left">
                        <Badge label={badge.label} variant={badge.variant} size="sm" />
                        <Badge label={agencyName} variant="secondary" size="sm" />
                      </div>
                      <Typography variant="label" color="surface-variant">
                        {new Date(task.createdAt).toLocaleString()}
                      </Typography>
                    </div>
                    <Typography variant="body" className="task-card-input">
                      {task.input}
                    </Typography>
                    {task.output && (
                      <div className="task-card-output">
                        <Typography variant="label" color="surface-variant">
                          Output final
                        </Typography>
                        <Typography variant="body" className="task-card-output-text">
                          {task.output}
                        </Typography>
                      </div>
                    )}
                    <div className="task-card-meta">
                      {completedCount > 0 && (
                        <Typography variant="label" color="surface-variant">
                          {completedCount} step{completedCount > 1 ? 's' : ''} concluído
                          {completedCount > 1 ? 's' : ''}
                        </Typography>
                      )}
                      {task.targetStepId && (
                        <Typography variant="label" color="surface-variant">
                          Com step alvo definido
                        </Typography>
                      )}
                      {task.dependsOnTaskId && (
                        <Typography variant="label" color="surface-variant">
                          Com dependência
                        </Typography>
                      )}
                    </div>
                    <div className="task-card-footer">
                      <span />
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(task.id);
                        }}
                      >
                        Excluir
                      </Button>
                    </div>
                  </Card>
                );
              })
          )}
        </div>
      </div>
      <ConfirmDialog {...dialogProps} />
    </div>
  );
};

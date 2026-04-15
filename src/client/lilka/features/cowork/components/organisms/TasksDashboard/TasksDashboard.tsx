import type React from 'react';
import { useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Select } from '@/client/lilka/components/molecules/Select';
import { TabItem } from '@/client/lilka/components/molecules/TabItem';
import { Badge } from '@/client/lilka/components/ui/badge';
import { Button } from '@/client/lilka/components/ui/button';
import { Input } from '@/client/lilka/components/ui/input';
import { useConfirm } from '@/client/lilka/hooks/useConfirm';
import { trpc } from '@/client/lilka/service';
import type { TaskData } from '../../../hooks/useKanbanTasks';
import { PanelHeader } from '../../PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';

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
    <div className="flex h-full flex-1 flex-col">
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

      <div className="flex flex-1 flex-col gap-[var(--spacing-4)] overflow-y-auto p-[var(--spacing-4)]">
        <FormField
          placeholder="Buscar task..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {showCreateForm && (
          <div className="flex flex-col gap-[var(--spacing-3)] rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-surface-container-low p-[var(--spacing-4)]">
            <div className="flex flex-col gap-[var(--spacing-1)]">
              <span className="text-[length:var(--text-sm)] text-[var(--on-surface-variant)]">
                Agência
              </span>
              <Select
                fullWidth
                value={newTask.agencyId}
                onValueChange={(val) => setNewTask((p) => ({ ...p, agencyId: val }))}
                placeholder="Selecione..."
                options={(agencies ?? []).map((a) => ({ value: a.id, label: a.name }))}
              />
            </div>
            <div className="flex flex-col gap-[var(--spacing-1)]">
              <span className="text-[length:var(--text-sm)] text-[var(--on-surface-variant)]">
                Input
              </span>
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

        <div className="flex flex-col gap-[var(--spacing-2)]">
          {query.isLoading ? (
            <Typography variant="body" color="surface-variant">
              Carregando tasks...
            </Typography>
          ) : query.error ? (
            <Typography variant="body" color="error">
              Erro: {query.error.message}
            </Typography>
          ) : tasks.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-[var(--spacing-2)] py-[var(--spacing-6)] text-center">
              <Icon
                name="list-checks"
                size={48}
                className="mb-[var(--spacing-2)] text-[var(--on-surface-variant)] opacity-40"
              />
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
                    className="group"
                    onClick={() => {
                      if (task.agency?.id) {
                        setSelectedAgencyId(task.agency.id);
                        setActivePanel('AGENCY_DETAIL');
                      }
                    }}
                  >
                    <div className="mb-[var(--spacing-2)] flex items-center justify-between">
                      <div className="flex items-center gap-[var(--spacing-2)]">
                        <Badge label={badge.label} variant={badge.variant} size="sm" />
                        <Badge label={agencyName} variant="secondary" size="sm" />
                      </div>
                      <Typography variant="label" color="surface-variant">
                        {new Date(task.createdAt).toLocaleString()}
                      </Typography>
                    </div>
                    <Typography variant="body" className="whitespace-pre-wrap break-words">
                      {task.input}
                    </Typography>
                    {task.output && (
                      <div className="mt-[var(--spacing-2)] flex flex-col gap-[var(--spacing-1)] rounded-[var(--radius-sm)] border border-[color-mix(in_srgb,hsl(var(--color-success))_20%,transparent)] bg-[color-mix(in_srgb,hsl(var(--color-success))_8%,var(--surface-container-low))] px-[var(--spacing-3)] py-[var(--spacing-2)]">
                        <Typography variant="label" color="surface-variant">
                          Output final
                        </Typography>
                        <Typography variant="body" className="whitespace-pre-wrap break-words">
                          {task.output}
                        </Typography>
                      </div>
                    )}
                    <div className="mt-[var(--spacing-2)] flex flex-wrap gap-[var(--spacing-4)]">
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
                    <div className="mt-[var(--spacing-2)] flex items-center justify-between border-t border-[var(--outline-variant)] pt-[var(--spacing-2)]">
                      <span className="font-mono text-[length:var(--text-xs)] opacity-0 transition-opacity duration-150 group-hover:opacity-50">
                        {task.id}
                      </span>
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

import type { TaskData } from '@client/lilka/features/cowork/hooks/useKanbanTasks';
import { useTasksData } from '@client/lilka/features/cowork/hooks/useTasksData';
import type React from 'react';
import { useState } from 'react';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Select } from '@/client/lilka/components/molecules/Select';
import { TabItem } from '@/client/lilka/components/molecules/TabItem';
import { Button } from '@/client/lilka/components/ui/button';
import { Icon } from '@/client/lilka/components/ui/icon';
import { Input } from '@/client/lilka/components/ui/input';
import { useConfirm } from '@/client/lilka/hooks/useConfirm';
import { cn } from '@/client/lilka/lib/utils';
import { PanelHeader } from '../../PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';

type StatusFilter = 'all' | 'pending' | 'running' | 'completed' | 'failed';

type StatusTone = 'neutral' | 'accent' | 'success' | 'error';

const STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  pending: { label: 'Pendente', tone: 'neutral' },
  running: { label: 'Executando', tone: 'accent' },
  completed: { label: 'Concluído', tone: 'success' },
  failed: { label: 'Falhou', tone: 'error' },
};

const STATUS_TONE_CLASS: Record<StatusTone, string> = {
  neutral: 'border-border bg-fg-muted/5 text-fg-muted',
  accent: 'border-[var(--amber-soft-border)] bg-accent/10 text-accent',
  success: 'border-[var(--success-soft-border)] bg-[var(--success-soft-bg)] text-[var(--success-soft-fg)]',
  error: 'border-[var(--error-soft-border)] bg-[var(--error-soft-bg)] text-[var(--error-soft-fg)]',
};

const STATUS_DOT_CLASS: Record<StatusTone, string> = {
  neutral: 'bg-fg-subtle',
  accent: 'bg-accent',
  success: 'bg-[var(--success-soft-fg)]',
  error: 'bg-[var(--error-soft-fg)]',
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

  const { tasks: taskData, agencies, isLoading, error, createTasks, deleteTask } = useTasksData(filter);

  const tasks = taskData as unknown as TaskData[];

  const handleCreate = () => {
    if (!newTask.agencyId || !newTask.input) return;
    createTasks.mutate(
      [
        {
          type: 'agency' as const,
          agencyId: newTask.agencyId,
          input: newTask.input,
          targetStepId: newTask.targetStepId || undefined,
          dependsOnTaskId: newTask.dependsOnTaskId || undefined,
        },
      ],
      {
        onSuccess: () => {
          setShowCreateForm(false);
          setNewTask({ agencyId: '', input: '', targetStepId: '', dependsOnTaskId: '' });
        },
      },
    );
  };

  const handleDelete = async (taskId: string) => {
    const confirmed = await confirm({
      title: 'Excluir Task',
      message: 'Excluir esta task?',
      confirmLabel: 'Excluir',
    });
    if (confirmed) deleteTask.mutate({ id: taskId });
  };

  return (
    <div className="flex h-full flex-1 flex-col">
      <PanelHeader
        title="Tasks"
        subtitle="Execuções de agências — histórico e acompanhamento."
        icon="list-checks"
        onActionClick={() => setShowCreateForm(!showCreateForm)}
        actionLabel={showCreateForm ? 'Cancelar' : 'Nova Task'}
      >
        <TabItem label="Todas" active={filter === 'all'} onClick={() => setFilter('all')} />
        <TabItem label="Pendentes" active={filter === 'pending'} onClick={() => setFilter('pending')} />
        <TabItem label="Executando" active={filter === 'running'} onClick={() => setFilter('running')} />
        <TabItem label="Concluídas" active={filter === 'completed'} onClick={() => setFilter('completed')} />
        <TabItem label="Falhas" active={filter === 'failed'} onClick={() => setFilter('failed')} />
      </PanelHeader>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-6 py-6 md:px-8 md:py-8">
        <FormField placeholder="Buscar task..." value={search} onChange={(e) => setSearch(e.target.value)} />
        {showCreateForm && (
          <div className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm text-fg-muted">Agência</span>
              <Select
                fullWidth
                value={newTask.agencyId}
                onValueChange={(val) => setNewTask((p) => ({ ...p, agencyId: val }))}
                placeholder="Selecione..."
                options={(agencies ?? []).map((a) => ({ value: a.id, label: a.name }))}
              />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-sm text-fg-muted">Input</span>
              <Input fullWidth value={newTask.input} onChange={(e) => setNewTask((p) => ({ ...p, input: e.target.value }))} />
            </div>
            <Button variant="primary" size="sm" onClick={handleCreate} disabled={!newTask.agencyId || !newTask.input || createTasks.isPending}>
              Criar Task
            </Button>
          </div>
        )}

        {isLoading ? (
          <p className="m-0 font-editorial text-sm italic text-fg-muted">Carregando tasks...</p>
        ) : error ? (
          <p className="m-0 font-editorial text-sm italic text-[var(--error)]">Erro: {error.message}</p>
        ) : tasks.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
            <Icon name="list-checks" size={40} className="text-fg-subtle" />
            <h3 className="m-0 font-display text-xl text-fg">Nenhuma task encontrada.</h3>
            <p className="m-0 font-editorial text-sm italic text-fg-muted">
              {filter !== 'all' ? `Nenhuma task com status '${STATUS_META[filter]?.label || filter}'.` : 'Crie uma nova task para começar.'}
            </p>
            <Button variant="primary" size="sm" className="accent-glow mt-2" onClick={() => setShowCreateForm(true)}>
              Nova Task
            </Button>
          </div>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {tasks
              .filter((task) => {
                if (!search.trim()) return true;
                const q = search.toLowerCase();
                const agencyName = task.agency?.name || '';
                return task.input?.toLowerCase().includes(q) || agencyName.toLowerCase().includes(q);
              })
              .map((task) => {
                const meta = STATUS_META[task.status] ?? { label: task.status, tone: 'neutral' as StatusTone };
                const agencyName = task.agency?.name || 'Agência desconhecida';
                const completedSteps = task.completedStepIds ?? [];
                const completedCount = Array.isArray(completedSteps)
                  ? completedSteps.filter(Boolean).length
                  : String(completedSteps).split(',').filter(Boolean).length;
                return (
                  <li key={task.id} className="border-b border-border last:border-0">
                    <div className="group flex flex-col gap-2 py-4 transition duration-fast ease-out hover:bg-surface">
                      <button
                        type="button"
                        onClick={() => {
                          if (task.agency?.id) {
                            setSelectedAgencyId(task.agency.id);
                            setActivePanel('AGENCY_DETAIL');
                          }
                        }}
                        className="flex w-full flex-col items-start text-left"
                      >
                        <div className="flex w-full flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className={cn('inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs', STATUS_TONE_CLASS[meta.tone])}>
                              <span className={cn('inline-block h-1.5 w-1.5 rounded-full', STATUS_DOT_CLASS[meta.tone])} aria-hidden />
                              {meta.label}
                            </span>
                            <span className="text-xs text-fg-muted">{agencyName}</span>
                          </div>
                          <span className="font-mono text-xs text-fg-subtle">{new Date(task.createdAt).toLocaleString()}</span>
                        </div>
                        <p className="m-0 mt-2 whitespace-pre-wrap break-words text-sm leading-[1.55] text-fg">{task.input}</p>
                        {task.output && (
                          <div className="mt-3 w-full rounded-sm border border-[var(--success-soft-border)] bg-[var(--success-soft-bg)] px-3 py-2">
                            <span className="block text-xs uppercase tracking-[0.04em] text-[var(--success-soft-fg)]">Output final</span>
                            <p className="m-0 mt-1 whitespace-pre-wrap break-words text-sm leading-[1.55] text-fg">{task.output}</p>
                          </div>
                        )}
                        <span className="mt-2 flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                          {completedCount > 0 && (
                            <span>
                              {completedCount} step{completedCount > 1 ? 's' : ''} concluído{completedCount > 1 ? 's' : ''}
                            </span>
                          )}
                          {task.targetStepId && (
                            <>
                              {completedCount > 0 && <span className="text-fg-subtle">·</span>}
                              <span>Com step alvo</span>
                            </>
                          )}
                          {task.dependsOnTaskId && (
                            <>
                              {(completedCount > 0 || task.targetStepId) && <span className="text-fg-subtle">·</span>}
                              <span>Com dependência</span>
                            </>
                          )}
                        </span>
                      </button>
                      <div className="flex items-center justify-between gap-3 pt-1">
                        <span className="font-mono text-xs opacity-0 transition-opacity duration-fast group-hover:opacity-50">{task.id}</span>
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
                    </div>
                  </li>
                );
              })}
          </ul>
        )}
      </div>
      <ConfirmDialog {...dialogProps} />
    </div>
  );
};

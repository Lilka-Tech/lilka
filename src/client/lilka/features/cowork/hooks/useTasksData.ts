import { trpc } from '@/client/lilka/service';

export const useTasksData = (filter: string) => {
  const allQuery = trpc.tasksRouter.queryTasks.useQuery(undefined, { enabled: filter === 'all' });
  const statusQuery = trpc.tasksRouter.queryTasksByStatus.useQuery(
    { status: filter as 'pending' | 'running' | 'completed' | 'failed' },
    { enabled: filter !== 'all' },
  );
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();
  const utils = trpc.useUtils();

  const query = filter === 'all' ? allQuery : statusQuery;

  const createTasks = trpc.tasksRouter.createTasks.useMutation({
    onSuccess: () => {
      utils.tasksRouter.queryTasks.invalidate();
      utils.tasksRouter.queryTasksByStatus.invalidate();
    },
  });

  const deleteTask = trpc.tasksRouter.deleteTask.useMutation({
    onSuccess: () => {
      utils.tasksRouter.queryTasks.invalidate();
      utils.tasksRouter.queryTasksByStatus.invalidate();
    },
  });

  return {
    tasks: (query.data || []) as unknown[],
    agencies: agencies ?? [],
    isLoading: query.isLoading,
    error: query.error,
    createTasks,
    deleteTask,
    utils,
  };
};

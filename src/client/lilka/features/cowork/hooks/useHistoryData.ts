import { trpc } from '@/client/lilka/service';

export const useHistoryData = (filter: string) => {
  const query = trpc.tasksRouter.queryTasks.useQuery(filter === 'all' ? {} : { type: filter as 'raw' | 'agency' | 'step' | 'command' | 'subagent' });
  return { tasks: query.data ?? [], isLoading: query.isLoading, error: query.error };
};

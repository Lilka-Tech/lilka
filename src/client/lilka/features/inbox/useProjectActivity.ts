import { useMemo } from 'react';
import { trpc } from '@/client/lilka/service';

export interface ProjectActivityEntry {
  projectId: string;
  runningConversations: number;
  runningTasks: number;
  runningCount: number;
  unreadCount: number;
}

export function useProjectActivity(enabled = true) {
  const query = trpc.notificationRouter.queryProjectActivity.useQuery(undefined, {
    enabled,
    refetchInterval: 5_000,
    refetchIntervalInBackground: false,
    staleTime: 2_000,
  });

  const byProjectId = useMemo(() => {
    const map = new Map<string, ProjectActivityEntry>();
    for (const entry of query.data?.projects ?? []) {
      map.set(entry.projectId, {
        ...entry,
        runningCount: entry.runningConversations + entry.runningTasks,
      });
    }
    return map;
  }, [query.data?.projects]);

  return {
    unreadTotal: query.data?.unreadTotal ?? 0,
    byProjectId,
    isLoading: query.isLoading,
  };
}

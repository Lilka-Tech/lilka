import { useMemo } from 'react';
import { trpc } from '@/client/lilka/service';
import type { ProjectWithRemoteMeta } from '../types';

export function useSharedProjects() {
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const projects = (projectsQuery.data ?? []) as ProjectWithRemoteMeta[];

  const syncQueries = trpc.useQueries((t) => projects.map((project) => t.projectRouter.getProjectSyncState({ projectId: project.id })));

  const sharedProjects = useMemo(
    () =>
      projects.filter((_project, index) => {
        const sync = syncQueries[index]?.data;
        return Boolean(sync?.remoteId);
      }),
    [projects, syncQueries],
  );

  return {
    sharedProjects,
    isLoading: projectsQuery.isLoading || syncQueries.some((query) => query.isLoading),
    isError: projectsQuery.isError,
    error: projectsQuery.error as Error | null,
  };
}

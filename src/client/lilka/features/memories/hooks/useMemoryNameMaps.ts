import { useMemo } from 'react';
import { trpc } from '@/client/lilka/service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

export function useMemoryNameMaps() {
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery();

  return useMemo(
    () => ({
      [MemoryScopeType.PROJECT]: new Map((projectsQuery.data ?? []).map((item) => [item.id, item.name])),
      [MemoryScopeType.USER]: new Map<string, string>(),
    }),
    [projectsQuery.data],
  );
}

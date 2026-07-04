import { useMemo } from 'react';
import { trpc } from '@/client/lilka/service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

export function useMemoryNameMaps() {
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery();

  return useMemo(
    () => ({
      [MemoryScopeType.AGENT]: new Map((agentsQuery.data ?? []).map((item) => [item.id, item.name])),
      [MemoryScopeType.AGENCY]: new Map((agenciesQuery.data ?? []).map((item) => [item.id, item.name])),
      [MemoryScopeType.PROJECT]: new Map((projectsQuery.data ?? []).map((item) => [item.id, item.name])),
      [MemoryScopeType.USER]: new Map<string, string>(),
    }),
    [agenciesQuery.data, agentsQuery.data, projectsQuery.data],
  );
}

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { trpc } from '@/client/lilka/service';
import { projectSyncDirtyTracker } from './ProjectSyncDirtyTracker';
import { type ProjectSyncRuntimeState, projectSyncOrchestrator } from './ProjectSyncOrchestrator';

type UseProjectSyncOptions = {
  enabled?: boolean;
  pullOnMount?: boolean;
};

export function useProjectSync(projectId: string, options: UseProjectSyncOptions = {}) {
  const { enabled = true, pullOnMount = false } = options;
  const utils = trpc.useUtils();

  const syncStateQuery = trpc.projectRouter.getProjectSyncState.useQuery({ projectId }, { enabled: Boolean(projectId) && enabled, staleTime: 15_000 });

  const [runtimeState, setRuntimeState] = useState<ProjectSyncRuntimeState>(() => projectSyncOrchestrator.getState(projectId));
  const lastSyncedRef = useRef<string | null>(null);

  const isDirty = useSyncExternalStore(
    (listener) => projectSyncDirtyTracker.subscribe(listener),
    () => (projectId ? projectSyncDirtyTracker.isDirty(projectId) : false),
    () => false,
  );

  useEffect(() => {
    if (!enabled || !projectId) return;

    const unsubscribe = projectSyncOrchestrator.subscribe((state) => {
      if (state.projectId === projectId) {
        setRuntimeState({ ...state });
      }
    });

    if (pullOnMount) {
      projectSyncOrchestrator.start(projectId);
    }

    return () => {
      unsubscribe();
      if (pullOnMount) {
        projectSyncOrchestrator.stop(projectId);
      }
    };
  }, [enabled, projectId, pullOnMount]);

  const invalidateProjectQueries = useCallback(() => {
    void utils.projectRouter.queryProjects.invalidate();
    void utils.projectRouter.queryProjectById.invalidate({ id: projectId });
    void utils.projectRouter.getProjectSyncState.invalidate({ projectId });
    void utils.agentRouter.queryAgents.invalidate();
    void utils.agentRouter.queryAgentsByIds.invalidate();
    void utils.agencyRouter.queryAgencies.invalidate();
    void utils.agencyRouter.queryAgenciesByIds.invalidate();
    void utils.memoryRouter.queryMemories.invalidate();
    void utils.conversationRouter.queryConversations.invalidate();
  }, [projectId, utils.agencyRouter, utils.agentRouter, utils.conversationRouter, utils.memoryRouter, utils.projectRouter]);

  useEffect(() => {
    if (!runtimeState.lastSyncedAt || runtimeState.lastSyncedAt === lastSyncedRef.current) return;
    lastSyncedRef.current = runtimeState.lastSyncedAt;
    invalidateProjectQueries();
  }, [invalidateProjectQueries, runtimeState.lastSyncedAt]);

  const push = useCallback(async () => {
    const result = await projectSyncOrchestrator.push(projectId);
    if (result.status === 'ok') {
      invalidateProjectQueries();
    }
    return result;
  }, [invalidateProjectQueries, projectId]);

  const pull = useCallback(async () => {
    await projectSyncOrchestrator.pull(projectId);
    invalidateProjectQueries();
  }, [invalidateProjectQueries, projectId]);

  const resolveConflicts = useCallback(
    async (resolutions: Record<string, 'local' | 'remote'>) => {
      const result = await projectSyncOrchestrator.resolveConflicts(projectId, resolutions);
      if (result.status === 'ok') {
        invalidateProjectQueries();
      }
      return result;
    },
    [invalidateProjectQueries, projectId],
  );

  const enableSharing = useCallback(async () => {
    const result = await projectSyncOrchestrator.enableSharing(projectId);
    invalidateProjectQueries();
    return result;
  }, [invalidateProjectQueries, projectId]);

  return {
    syncState: syncStateQuery.data ?? null,
    phase: runtimeState.phase,
    lastError: runtimeState.lastError,
    conflicts: runtimeState.conflicts,
    pendingMerge: runtimeState.pendingMerge,
    lastSyncedAt: runtimeState.lastSyncedAt ?? syncStateQuery.data?.lastSyncedAt ?? null,
    isDirty,
    isSyncing: runtimeState.phase === 'pushing' || runtimeState.phase === 'pulling' || syncStateQuery.data?.lastSyncStatus === 'syncing',
    hasConflict: runtimeState.phase === 'conflict',
    isLoadingSyncState: syncStateQuery.isLoading,
    refetchSyncState: () => syncStateQuery.refetch(),
    push,
    pull,
    resolveConflicts,
    enableSharing,
  };
}

import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAppToast } from '@/client/lilka/components/molecules/Toast/ToastProvider';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { useProjectSync } from '../sync/useProjectSync';
import { type ProjectHarnessAgency, type ProjectHarnessAgent, type ProjectScope, type ProjectWithRemoteMeta } from '../types';

function ActiveProjectTeamSync({ projectId, enabled }: { projectId: string; enabled: boolean }) {
  useProjectSync(projectId, { enabled, pullOnMount: true });
  return null;
}

type ActiveProjectContextValue = {
  projectId: string;
  project: ProjectWithRemoteMeta | null;
  scope: ProjectScope | null;
  remoteId: string | null;
  isShared: boolean;
  isLoading: boolean;
  isProjectLoading: boolean;
  isEntitiesLoading: boolean;
  isError: boolean;
  error: Error | null;
  isHarnessSyncing?: boolean;
  harnessSyncError?: string | null;
  refetch: () => void;
};

const ActiveProjectContext = createContext<ActiveProjectContextValue | null>(null);

function toHarnessAgent(agent: AgentResponse): ProjectHarnessAgent {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description ?? null,
    type: agent.type,
    acpProvider: agent.acpProvider ?? null,
    executionSequence: agent.executionSequence,
    model: agent.model,
  };
}

function toHarnessAgency(agency: AgencyResponse): ProjectHarnessAgency {
  return {
    id: agency.id,
    name: agency.name,
    description: agency.description ?? null,
    steps: Array.isArray(agency.steps) ? agency.steps : [],
  };
}

export function ActiveProjectProvider({ children }: { children: ReactNode }) {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const utils = trpc.useUtils();
  const toast = useAppToast();
  const projectQuery = trpc.projectRouter.queryProjectById.useQuery({ id: projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const project = (projectQuery.data ?? null) as ProjectWithRemoteMeta | null;
  const syncStateQuery = trpc.projectRouter.getProjectSyncState.useQuery({ projectId }, { enabled: Boolean(projectId && project), staleTime: 30_000 });

  const [isHarnessSyncing, setIsHarnessSyncing] = useState(false);
  const [harnessSyncError, setHarnessSyncError] = useState<string | null>(null);
  const ensureSharingFromDisk = trpc.harnessRouter.ensureSharingFromDisk.useMutation({
    onMutate: () => {
      setIsHarnessSyncing(true);
      setHarnessSyncError(null);
    },
    onSuccess: async (result) => {
      if (!result?.adopted) return;
      await Promise.all([
        projectQuery.refetch(),
        utils.conversationRouter.queryConversations.invalidate({ projectId }),
        utils.taskRouter.queryTasks.invalidate({ projectId }),
        utils.lineRouter.queryLinesByIds.invalidate(),
        utils.lineRouter.queryLinesByProject.invalidate({ projectId }),
        utils.agentRouter.queryAgentsByIds.invalidate(),
        utils.agentRouter.queryAgentsByProject.invalidate({ projectId }),
        utils.harnessRouter.status.invalidate({ id: projectId }),
      ]);
    },
    onError: (err) => {
      const message = err.message || uiText('projects.could.not.verify.harness.6d4170');
      setHarnessSyncError(message);
      toast.error(message);
    },
    onSettled: () => {
      setIsHarnessSyncing(false);
    },
  });
  const ensureAttemptedKeyRef = useRef<string | null>(null);
  const { mutate: ensureSharingFromDiskMutate } = ensureSharingFromDisk;

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset local sync indicator whenever the active project changes
  useEffect(() => {
    setIsHarnessSyncing(false);
    setHarnessSyncError(null);
  }, [projectId]);

  useEffect(() => {
    if (!projectId || !project || project.workspaceKind === 'home') return;
    if (!project.localFolderPath?.trim() && !project.harnessRepositoryPath?.trim()) return;
    if ((project.harnessSharingEnabled && project.harnessAdoptionStatus === 'adopted') || project.harnessAdoptionStatus === 'declined') return;
    const attemptKey = `${projectId}:${project.harnessAdoptionStatus}:${String(project.harnessSharingEnabled)}`;
    if (ensureAttemptedKeyRef.current === attemptKey || isHarnessSyncing) return;
    ensureAttemptedKeyRef.current = attemptKey;
    ensureSharingFromDiskMutate({ projectId });
  }, [projectId, project, isHarnessSyncing, ensureSharingFromDiskMutate]);

  // Stabilize array references to avoid unnecessary deep comparisons in TanStack Query on every render.
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentional serialized-key dependency for referential stability
  const linkedAgentIds = useMemo(() => project?.linkedAgentIds ?? [], [project?.linkedAgentIds?.join(',')]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentional serialized-key dependency for referential stability
  const linkedAgencyIds = useMemo(() => project?.linkedAgencyIds ?? [], [project?.linkedAgencyIds?.join(',')]);

  const agentsByIdsQuery = trpc.agentRouter.queryAgentsByIds.useQuery({ ids: linkedAgentIds }, { enabled: linkedAgentIds.length > 0, staleTime: 30_000 });
  const agenciesByIdsQuery = trpc.lineRouter.queryLinesByIds.useQuery({ ids: linkedAgencyIds }, { enabled: linkedAgencyIds.length > 0, staleTime: 30_000 });

  const remoteId = syncStateQuery.data?.remoteId ?? null;
  const isShared = Boolean(remoteId && syncStateQuery.data?.syncEnabled);

  const scope = useMemo((): ProjectScope | null => {
    if (!project || !projectId) return null;
    // System agents are internal hook engines; project surfaces never list them.
    const seenAgentIds = new Set<string>();
    const linkedAgents = ((agentsByIdsQuery.data ?? []) as AgentResponse[])
      .filter((agent) => {
        if (agent.type === 'system' || seenAgentIds.has(agent.id)) return false;
        seenAgentIds.add(agent.id);
        return true;
      })
      .map(toHarnessAgent);
    const seenAgencyIds = new Set<string>();
    const linkedAgencies = ((agenciesByIdsQuery.data ?? []) as AgencyResponse[])
      .filter((agency) => {
        if (seenAgencyIds.has(agency.id)) return false;
        seenAgencyIds.add(agency.id);
        return true;
      })
      .map(toHarnessAgency);
    return { projectId, project: { ...project, remoteId }, linkedAgents, linkedAgencies, remoteId, isShared };
  }, [agenciesByIdsQuery.data, agentsByIdsQuery.data, isShared, project, projectId, remoteId]);

  // Sync metadata (remote id, share flag) loads in the background so the workspace
  // shell can paint as soon as the project record resolves.
  const isProjectLoading = projectQuery.isLoading;
  const isEntitiesLoading = (linkedAgentIds.length > 0 && agentsByIdsQuery.isLoading) || (linkedAgencyIds.length > 0 && agenciesByIdsQuery.isLoading);

  const value = useMemo(
    (): ActiveProjectContextValue => ({
      projectId,
      project: project ? { ...project, remoteId } : null,
      scope,
      remoteId,
      isShared,
      isLoading: isProjectLoading || isEntitiesLoading,
      isProjectLoading,
      isEntitiesLoading,
      isError: projectQuery.isError || syncStateQuery.isError,
      error: (projectQuery.error as Error | null) ?? (syncStateQuery.error as Error | null),
      isHarnessSyncing,
      harnessSyncError,
      refetch: () => {
        void projectQuery.refetch();
        void syncStateQuery.refetch();
        void agentsByIdsQuery.refetch();
        void agenciesByIdsQuery.refetch();
      },
    }),
    [
      agenciesByIdsQuery,
      agentsByIdsQuery,
      harnessSyncError,
      isEntitiesLoading,
      isHarnessSyncing,
      isProjectLoading,
      isShared,
      project,
      projectId,
      projectQuery,
      remoteId,
      scope,
      syncStateQuery,
    ],
  );

  return (
    <ActiveProjectContext.Provider value={value}>
      {projectId ? <ActiveProjectTeamSync projectId={projectId} enabled={isShared} /> : null}
      {children}
    </ActiveProjectContext.Provider>
  );
}

export function useActiveProject(): ActiveProjectContextValue {
  const ctx = useContext(ActiveProjectContext);
  if (!ctx) throw new Error('useActiveProject must be used within ActiveProjectProvider');
  return ctx;
}

export function useOptionalActiveProject(): ActiveProjectContextValue | null {
  return useContext(ActiveProjectContext);
}

import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { useProjectSync } from '../sync/useProjectSync';
import { filterLinkedEntities, type ProjectHarnessAgency, type ProjectHarnessAgent, type ProjectScope, type ProjectWithRemoteMeta } from '../types';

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
  isError: boolean;
  error: Error | null;
  refetch: () => void;
};

const ActiveProjectContext = createContext<ActiveProjectContextValue | null>(null);

function toHarnessAgent(agent: AgentResponse): ProjectHarnessAgent {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description ?? null,
    icon: agent.icon ?? null,
    image: agent.image ?? null,
  };
}

function toHarnessAgency(agency: AgencyResponse): ProjectHarnessAgency {
  return {
    id: agency.id,
    name: agency.name,
    description: agency.description ?? null,
    icon: agency.icon ?? null,
    image: agency.image ?? null,
    steps: Array.isArray(agency.steps) ? agency.steps : [],
  };
}

export function ActiveProjectProvider({ children }: { children: ReactNode }) {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const projectQuery = trpc.projectRouter.queryProjectById.useQuery({ id: projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const syncStateQuery = trpc.projectRouter.getProjectSyncState.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });

  const project = (projectQuery.data ?? null) as ProjectWithRemoteMeta | null;
  const remoteId = syncStateQuery.data?.remoteId ?? null;
  const isShared = Boolean(remoteId && syncStateQuery.data?.syncEnabled);

  const scope = useMemo((): ProjectScope | null => {
    if (!project || !projectId) return null;
    const agentIds = project.linkedAgentIds ?? [];
    const agencyIds = project.linkedAgencyIds ?? [];
    const linkedAgents = filterLinkedEntities((agentsQuery.data ?? []) as AgentResponse[], agentIds).map(toHarnessAgent);
    const linkedAgencies = filterLinkedEntities((agenciesQuery.data ?? []) as AgencyResponse[], agencyIds).map(toHarnessAgency);
    return { projectId, project: { ...project, remoteId }, linkedAgents, linkedAgencies, remoteId, isShared };
  }, [agenciesQuery.data, agentsQuery.data, isShared, project, projectId, remoteId]);

  const value = useMemo(
    (): ActiveProjectContextValue => ({
      projectId,
      project: project ? { ...project, remoteId } : null,
      scope,
      remoteId,
      isShared,
      isLoading: projectQuery.isLoading || syncStateQuery.isLoading || agentsQuery.isLoading || agenciesQuery.isLoading,
      isError: projectQuery.isError || syncStateQuery.isError,
      error: (projectQuery.error as Error | null) ?? (syncStateQuery.error as Error | null),
      refetch: () => {
        void projectQuery.refetch();
        void syncStateQuery.refetch();
        void agentsQuery.refetch();
        void agenciesQuery.refetch();
      },
    }),
    [agenciesQuery, agentsQuery, isShared, project, projectId, projectQuery, remoteId, scope, syncStateQuery],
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

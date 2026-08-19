import { useMemo } from 'react';
import { describeCronExpression } from '@/client/lilka/features/improvements/describeCronExpression';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { trpc } from '@/client/lilka/service';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { MEMORY_EXTRACTION_AGENCY_NAME, MEMORY_MANAGER_AGENT_NAME } from '../memoryUiShared';

export function useMemoryAutomationInfo() {
  const projectId = useOptionalActiveProject()?.projectId ?? '';
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });
  const triggersQuery = trpc.triggerRouter.queryTriggers.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });

  return useMemo(() => {
    const agencies = agenciesQuery.data ?? [];
    const triggers = triggersQuery.data ?? [];
    const agents = agentsQuery.data ?? [];

    const agency = agencies.find((item) => item.name === MEMORY_EXTRACTION_AGENCY_NAME) ?? null;
    const agent = agents.find((item) => item.name === MEMORY_MANAGER_AGENT_NAME) ?? null;
    const cronTrigger =
      triggers.find((trigger) => trigger.type === TriggerType.CRON && trigger.agencyId === agency?.id && trigger.isActive) ??
      triggers.find((trigger) => trigger.type === TriggerType.CRON && trigger.agencyId === agency?.id) ??
      null;

    const cronExpression = cronTrigger?.cronExpression ?? null;
    const cronSummary = describeCronExpression(cronExpression, cronTrigger?.timezone ?? null);

    return {
      isLoading: agenciesQuery.isLoading || triggersQuery.isLoading || agentsQuery.isLoading,
      isError: agenciesQuery.isError || triggersQuery.isError || agentsQuery.isError,
      agency,
      agent,
      cronTrigger,
      cronExpression,
      cronSummary,
      triggerActive: cronTrigger?.isActive ?? false,
    };
  }, [
    agenciesQuery.data,
    agenciesQuery.isError,
    agenciesQuery.isLoading,
    agentsQuery.data,
    agentsQuery.isError,
    agentsQuery.isLoading,
    triggersQuery.data,
    triggersQuery.isError,
    triggersQuery.isLoading,
  ]);
}

import { useCallback, useMemo } from 'react';
import { describeCronExpression } from '@/client/lilka/features/improvements/describeCronExpression';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { trpc } from '@/client/lilka/service';
import { MemoryExtractionStatus } from '@/server/shared/enums/memories/memory-extraction-status.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { MEMORY_EXTRACTION_AGENCY_NAME, MEMORY_MANAGER_AGENT_NAME } from '../memoryUiShared';

export function useMemoryAutomationInfo() {
  const projectId = useOptionalActiveProject()?.projectId ?? '';
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });
  const triggersQuery = trpc.triggerRouter.queryTriggers.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const conversationsQuery = trpc.conversationRouter.queryConversations.useQuery({ projectId }, { enabled: Boolean(projectId), refetchInterval: 5_000 });
  const retryMutation = trpc.memoryRouter.retryProjectExtraction.useMutation();
  const retryPending = useCallback(async () => {
    if (!projectId) return 0;
    const result = await retryMutation.mutateAsync({ projectId });
    await conversationsQuery.refetch();
    return result.scheduledCount;
  }, [conversationsQuery.refetch, projectId, retryMutation.mutateAsync]);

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
    const conversations = conversationsQuery.data ?? [];
    const pendingCount = conversations.filter(
      (conversation) =>
        !conversation.memoryExtractionSourceUpdatedAt ||
        new Date(conversation.memoryExtractionSourceUpdatedAt).getTime() < new Date(conversation.updatedAt).getTime(),
    ).length;
    const failed = conversations.filter((conversation) => conversation.memoryExtractionStatus === MemoryExtractionStatus.FAILED);
    const runningCount = conversations.filter((conversation) => conversation.memoryExtractionStatus === MemoryExtractionStatus.RUNNING).length;
    const latest = [...conversations]
      .filter((conversation) => conversation.memoryExtractionAttemptedAt)
      .sort((left, right) => new Date(String(right.memoryExtractionAttemptedAt)).getTime() - new Date(String(left.memoryExtractionAttemptedAt)).getTime())[0];

    return {
      isLoading: agenciesQuery.isLoading || triggersQuery.isLoading || agentsQuery.isLoading || conversationsQuery.isLoading,
      isError: agenciesQuery.isError || triggersQuery.isError || agentsQuery.isError || conversationsQuery.isError,
      agency,
      agent,
      cronTrigger,
      cronExpression,
      cronSummary,
      triggerActive: cronTrigger?.isActive ?? false,
      automaticExtraction: true,
      conversationCount: conversations.length,
      pendingCount,
      runningCount,
      failedCount: failed.length,
      latestExtraction: latest ?? null,
      latestError: failed[0]?.memoryExtractionError ?? null,
      retryPending,
      retrying: retryMutation.isPending,
      retryError: retryMutation.error?.message ?? null,
    };
  }, [
    agenciesQuery.data,
    agenciesQuery.isError,
    agenciesQuery.isLoading,
    agentsQuery.data,
    agentsQuery.isError,
    agentsQuery.isLoading,
    conversationsQuery.data,
    conversationsQuery.isError,
    conversationsQuery.isLoading,
    triggersQuery.data,
    triggersQuery.isError,
    triggersQuery.isLoading,
    retryMutation.error?.message,
    retryMutation.isPending,
    retryPending,
  ]);
}

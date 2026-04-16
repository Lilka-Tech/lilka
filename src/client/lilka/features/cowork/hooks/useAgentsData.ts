import { trpc } from '@/client/lilka/service';

export const useAgentsData = () => {
  const { data: agents, isLoading, error } = trpc.agentRouter.queryAgents.useQuery();
  return { agents: agents ?? [], isLoading, error };
};

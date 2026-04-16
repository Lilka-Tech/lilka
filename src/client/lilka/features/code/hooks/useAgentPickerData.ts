import { trpc } from '@/client/lilka/service';

export const useAgentPickerData = () => {
  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();

  return { agents };
};

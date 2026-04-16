import { trpc } from '@/client/lilka/service';

export const useEntityPickerData = () => {
  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();

  return { agents, agencies };
};

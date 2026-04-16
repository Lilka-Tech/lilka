import { trpc } from '@/client/lilka/service';

export const useCommandPaletteData = (isOpen: boolean) => {
  const { data: agents } = trpc.agentRouter.queryAgents.useQuery(undefined, { enabled: isOpen });
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery(undefined, { enabled: isOpen });
  const { data: commands } = trpc.commandRouter.queryCommands.useQuery(undefined, { enabled: isOpen });

  return { agents, agencies, commands };
};

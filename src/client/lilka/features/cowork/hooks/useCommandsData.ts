import { trpc } from '@/client/lilka/service';

export const useCommandsData = () => {
  const { data: commands, isLoading, error } = trpc.commandRouter.queryCommands.useQuery();
  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();
  const utils = trpc.useUtils();

  const deleteCommand = trpc.commandRouter.deleteCommand.useMutation({
    onSuccess: () => {
      utils.commandRouter.queryCommands.invalidate();
    },
  });

  return {
    commands: commands ?? [],
    agents: agents ?? [],
    isLoading,
    error,
    deleteCommand,
  };
};

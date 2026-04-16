import { trpc } from '@/client/lilka/service';

interface UseCreateCommandOptions {
  editingId: string | null;
  onSuccess?: () => void;
  onError?: (message: string) => void;
}

export const useCreateCommand = ({ editingId, onSuccess, onError }: UseCreateCommandOptions) => {
  const utils = trpc.useUtils();
  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();

  const { data: existingCommand } = trpc.commandRouter.queryCommandById.useQuery(editingId || '', {
    enabled: !!editingId,
  });

  const createCommand = trpc.commandRouter.createCommand.useMutation({
    onSuccess: () => {
      utils.commandRouter.queryCommands.invalidate();
      onSuccess?.();
    },
    onError: (err) => onError?.(err.message),
  });

  const updateCommand = trpc.commandRouter.updateCommand.useMutation({
    onSuccess: () => {
      utils.commandRouter.queryCommands.invalidate();
      onSuccess?.();
    },
    onError: (err) => onError?.(err.message),
  });

  return { agents, existingCommand, createCommand, updateCommand };
};

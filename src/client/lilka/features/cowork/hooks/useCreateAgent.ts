import { trpc } from '@/client/lilka/service';

interface UseCreateAgentOptions {
  onSuccess?: () => void;
  onError?: (message: string) => void;
}

export const useCreateAgent = ({ onSuccess, onError }: UseCreateAgentOptions = {}) => {
  const utils = trpc.useUtils();

  const createAgent = trpc.agentRouter.createAgent.useMutation({
    onSuccess: () => {
      utils.agentRouter.queryAgents.invalidate();
      onSuccess?.();
    },
    onError: (error: unknown) => {
      const message = error instanceof Error ? error.message : 'Erro desconhecido';
      onError?.(`Erro ao criar agente: ${message}`);
    },
  });

  return { createAgent };
};

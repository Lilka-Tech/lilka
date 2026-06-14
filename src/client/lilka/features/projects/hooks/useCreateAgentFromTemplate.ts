import { trpc } from '@/client/lilka/service';

export function useCreateAgentFromTemplate() {
  const utils = trpc.useUtils();
  const mutation = trpc.projectCapabilityRouter.createAgentFromTemplate.useMutation({
    onSuccess: () => {
      void utils.agentRouter.queryAgents.invalidate();
    },
  });

  return {
    createFromTemplate: mutation.mutate,
    createFromTemplateAsync: mutation.mutateAsync,
    isCreating: mutation.isPending,
    isError: mutation.isError,
    error: mutation.error as Error | null,
  };
}

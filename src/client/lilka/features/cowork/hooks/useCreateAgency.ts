import { trpc } from '@/client/lilka/service';

interface UseCreateAgencyOptions {
  onSuccess?: () => void;
  onError?: (message: string) => void;
}

export const useCreateAgency = ({ onSuccess, onError }: UseCreateAgencyOptions = {}) => {
  const utils = trpc.useUtils();
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();

  const createAgency = trpc.agencyRouter.createAgency.useMutation({
    onSuccess: () => {
      utils.agencyRouter.queryAgencies.invalidate();
      onSuccess?.();
    },
    onError: (error: unknown) => {
      const message = error instanceof Error ? error.message : 'Erro desconhecido';
      onError?.(`Failed to create agency: ${message}`);
    },
  });

  return { agencies, createAgency };
};

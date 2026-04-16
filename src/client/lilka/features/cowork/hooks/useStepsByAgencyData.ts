import { trpc } from '@/client/lilka/service';

export const useStepsByAgencyData = (agencyId: string | undefined) => {
  const {
    data: steps = [],
    isLoading,
    error,
  } = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId || '', {
    enabled: !!agencyId,
  });

  return { steps, isLoading, error };
};

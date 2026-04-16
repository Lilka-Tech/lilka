import { trpc } from '@/client/lilka/service';

export const useAgenciesData = () => {
  const { data: agencies, isLoading, error } = trpc.agencyRouter.queryAgencies.useQuery();
  return { agencies: agencies ?? [], isLoading, error };
};

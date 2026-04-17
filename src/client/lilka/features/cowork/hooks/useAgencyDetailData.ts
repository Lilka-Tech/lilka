import { trpc } from '@/client/lilka/service';

export const useAgencyDetailData = (agencyId: string | undefined) => {
  const utils = trpc.useUtils();

  const {
    data: agency,
    isLoading,
    error,
  } = trpc.agencyRouter.queryAgencyById.useQuery(
    { id: agencyId || '' },
    {
      enabled: !!agencyId,
    },
  );

  const deleteAgencyMutation = trpc.agencyRouter.deleteAgency.useMutation({
    onSuccess: () => {
      utils.agencyRouter.queryAgencies.invalidate();
    },
  });

  const deleteAgency = (id: string) => deleteAgencyMutation.mutate({ id });

  return {
    agency,
    isLoading,
    error,
    deleteAgency,
    isDeleting: deleteAgencyMutation.isPending,
    deleteError: deleteAgencyMutation.error,
  };
};

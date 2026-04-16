import { trpc } from '@/client/lilka/service';

export const useProvidersSettings = () => {
  const { data: providers, isLoading } = trpc.providerRouter.queryProviders.useQuery();
  const utils = trpc.useUtils();

  const updateProvider = trpc.providerRouter.updateProvider.useMutation({
    onSuccess: () => utils.providerRouter.queryProviders.invalidate(),
  });

  return { providers, isLoading, updateProvider };
};

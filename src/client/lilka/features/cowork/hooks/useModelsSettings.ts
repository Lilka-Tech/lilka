import { trpc } from '@/client/lilka/service';

export const useModelsSettings = () => {
  const utils = trpc.useUtils();

  const syncAllModels = trpc.providerRouter.syncAllModels.useMutation({
    onSuccess: () => {
      utils.modelRouter.queryModels.invalidate();
    },
  });

  return { syncAllModels };
};

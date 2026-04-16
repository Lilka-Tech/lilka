import { trpc } from '@/client/lilka/service';

export const useTriggersData = () => {
  const { data: triggers, isLoading, error } = trpc.triggerRouter.queryTriggers.useQuery();
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();
  const utils = trpc.useUtils();

  const createTrigger = trpc.triggerRouter.createTrigger.useMutation({
    onSuccess: () => {
      utils.triggerRouter.queryTriggers.invalidate();
    },
  });

  const updateTrigger = trpc.triggerRouter.updateTrigger.useMutation({
    onSuccess: () => {
      utils.triggerRouter.queryTriggers.invalidate();
    },
  });

  const deleteTrigger = trpc.triggerRouter.deleteTrigger.useMutation({
    onSuccess: () => {
      utils.triggerRouter.queryTriggers.invalidate();
    },
  });

  return {
    triggers: triggers ?? [],
    agencies: agencies ?? [],
    isLoading,
    error,
    createTrigger,
    updateTrigger,
    deleteTrigger,
    utils,
  };
};

import { trpc } from '@/client/lilka/service';

export const useSettingsData = () => {
  const { data: settings, isLoading } = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const updateSettings = trpc.userSettingsRouter.updateUserSettings.useMutation();
  const utils = trpc.useUtils();

  return { settings, isLoading, updateSettings, utils };
};

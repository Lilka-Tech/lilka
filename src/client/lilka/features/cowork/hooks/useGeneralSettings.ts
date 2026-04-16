import { trpc } from '@/client/lilka/service';

export const useGeneralSettings = () => {
  const { data: settings, isLoading } = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const updateSettings = trpc.userSettingsRouter.updateUserSettings.useMutation();
  const utils = trpc.useUtils();

  const invalidateSettings = () => utils.userSettingsRouter.queryUserSettings.invalidate();

  return { settings, isLoading, updateSettings, invalidateSettings };
};

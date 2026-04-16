import { trpc } from '@/client/lilka/service';

export const useUserProfileData = () => {
  const { data: profile, isLoading, error } = trpc.userProfileRouter.queryProfile.useQuery();

  return { profile, isLoading, error };
};

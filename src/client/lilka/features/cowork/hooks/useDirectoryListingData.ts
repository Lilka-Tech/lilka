import { trpc } from '@/client/lilka/service';

export const useDirectoryListingData = (path: string, enabled = true) => {
  const {
    data: entries,
    isLoading,
    error,
  } = trpc.filesystemRouter.listDirectory.useQuery(
    { path },
    {
      enabled,
    },
  );

  return { entries, isLoading, error };
};

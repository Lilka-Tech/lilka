import { trpc } from '@/client/lilka/service';

export const useFolderBrowserData = (currentPath: string) => {
  const { data: entries, isLoading, error } = trpc.filesystemRouter.listDirectory.useQuery({ path: currentPath });

  return { entries, isLoading, error };
};

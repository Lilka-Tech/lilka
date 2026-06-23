import { trpc } from '@/client/lilka/service';

export type FolderBrowserEntry = {
  name: string;
  path: string;
  isDirectory: boolean;
};

export const useFolderBrowserData = (currentPath: string) => {
  const { data: entries, isLoading, error } = trpc.filesystemRouter.listDirectory.useQuery({ path: currentPath });

  return { entries: (entries ?? []) as unknown as FolderBrowserEntry[], isLoading, error };
};

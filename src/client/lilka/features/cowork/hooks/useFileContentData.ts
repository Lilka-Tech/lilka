import { trpc } from '@/client/lilka/service';

export const useFileContentData = (filePath: string | undefined) => {
  const {
    data: content,
    isLoading,
    error,
  } = trpc.filesystemRouter.readFile.useQuery(filePath || '', {
    enabled: !!filePath,
  });

  return { content, isLoading, error };
};

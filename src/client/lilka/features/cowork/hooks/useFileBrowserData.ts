import { trpc } from '@/client/lilka/service';

interface SelectedFile {
  name: string;
  path: string;
}

interface UseFileBrowserDataOptions {
  currentPath: string;
  selectedFile: SelectedFile | null;
  isTextFile: (name: string) => boolean;
  isImageFile: (name: string) => boolean;
  isPdfFile: (name: string) => boolean;
  isSearchOpen: boolean;
  debouncedQuery: string;
}

export const useFileBrowserData = ({
  currentPath,
  selectedFile,
  isTextFile,
  isImageFile,
  isPdfFile,
  isSearchOpen,
  debouncedQuery,
}: UseFileBrowserDataOptions) => {
  const { data: entries, isLoading, error } = trpc.filesystemRouter.listDirectory.useQuery({ path: currentPath });

  const { data: fileStat } = trpc.filesystemRouter.getFileStat.useQuery(
    { path: selectedFile?.path || '' },
    {
      enabled: !!selectedFile,
    },
  );

  const { data: fileContent } = trpc.filesystemRouter.readFile.useQuery(
    { path: selectedFile?.path || '' },
    {
      enabled: !!selectedFile && isTextFile(selectedFile.name),
    },
  );

  const canPreviewBinary = selectedFile && (isImageFile(selectedFile.name) || isPdfFile(selectedFile.name));

  const { data: binaryData } = trpc.filesystemRouter.readFileBinary.useQuery(
    { path: selectedFile?.path || '' },
    {
      enabled: !!canPreviewBinary,
    },
  );

  const { data: searchResults, isLoading: isSearching } = trpc.filesystemRouter.searchFiles.useQuery(
    { path: currentPath, query: debouncedQuery },
    { enabled: isSearchOpen && debouncedQuery.length >= 1 },
  );

  return {
    entries,
    isLoading,
    error,
    fileStat,
    fileContent,
    binaryData,
    searchResults,
    isSearching,
  };
};

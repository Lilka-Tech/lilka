import { useCallback, useState } from 'react';

interface UseFileExplorerReturn {
  expandedFolders: Set<string>;
  selectedFile: string | null;
  toggleFolder: (path: string) => void;
  selectFile: (path: string) => void;
}

export function useFileExplorer(): UseFileExplorerReturn {
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set(['.']));
  const [selectedFile, setSelectedFile] = useState<string | null>(null);

  const toggleFolder = useCallback((path: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }, []);

  const selectFile = useCallback((path: string) => {
    setSelectedFile(path);
  }, []);

  return { expandedFolders, selectedFile, toggleFolder, selectFile };
}

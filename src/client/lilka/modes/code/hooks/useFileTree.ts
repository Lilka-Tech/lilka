import { useCallback, useState } from 'react';

export interface FileNode {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileNode[];
  isExpanded?: boolean;
  isLoading?: boolean;
}

export function useFileTree(rootPath: string) {
  const [tree, setTree] = useState<FileNode[]>([]);

  const loadDirectory = useCallback(async (dirPath: string): Promise<FileNode[]> => {
    const response = await fetch(
      `/trpc/filesystemRouter.listDirectory?input=${encodeURIComponent(JSON.stringify(dirPath))}`,
    );
    const data = await response.json();
    const entries = data?.result?.data ?? [];
    return entries.map((entry: { name: string; isDirectory: boolean }) => ({
      name: entry.name,
      path: `${dirPath}/${entry.name}`,
      isDirectory: entry.isDirectory,
      isExpanded: false,
    }));
  }, []);

  const loadRoot = useCallback(async () => {
    if (!rootPath) return;
    const nodes = await loadDirectory(rootPath);
    setTree(nodes);
  }, [rootPath, loadDirectory]);

  const toggleDirectory = useCallback(
    async (nodePath: string) => {
      const updateNode = (nodes: FileNode[]): FileNode[] =>
        nodes.map((node) => {
          if (node.path === nodePath)
            return node.isExpanded
              ? { ...node, isExpanded: false }
              : { ...node, isExpanded: true, isLoading: true };
          if (node.children) return { ...node, children: updateNode(node.children) };
          return node;
        });
      setTree((prev) => updateNode(prev));

      const children = await loadDirectory(nodePath);
      setTree((prev) => {
        const setChildren = (nodes: FileNode[]): FileNode[] =>
          nodes.map((node) => {
            if (node.path === nodePath) return { ...node, children, isLoading: false };
            if (node.children) return { ...node, children: setChildren(node.children) };
            return node;
          });
        return setChildren(prev);
      });
    },
    [loadDirectory],
  );

  return { tree, loadRoot, toggleDirectory };
}

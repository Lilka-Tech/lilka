import { useCallback, useEffect, useRef, useState } from 'react';
import { matchesGitIgnorePatterns, normalizeGitIgnorePath, toGitIgnoreRelativePath } from '@/client/lilka/features/workspace-files/gitIgnorePathMatcher';
import { trpcClient } from '@/client/lilka/service';

export interface FileNode {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileNode[];
  isExpanded?: boolean;
  isLoading?: boolean;
}

export interface CodeExplorerVisibilityOptions {
  hideConfiguredFiles?: boolean;
  hiddenPatterns?: string[];
  rootPath?: string;
}

type DirectoryEntry = {
  name: string;
  isDirectory: boolean;
  path?: string;
};

export const DEFAULT_CODE_EXPLORER_HIDDEN_PATTERNS = [
  '.*',
  '!.specs',
  '.git',
  '.DS_Store',
  'Thumbs.db',
  'desktop.ini',
  'ehthumbs.db',
  '.env',
  '.env.*',
  '*.pem',
  '*.key',
  '*.crt',
  '.npmrc',
  '.pypirc',
  '.netrc',
  'id_rsa',
  'id_ed25519',
];

function joinExplorerPath(parentPath: string, name: string): string {
  const normalizedParent = parentPath.replace(/\/+$/, '');
  if (!normalizedParent) return name;
  if (normalizedParent === '/') return `/${name}`;
  return `${normalizedParent}/${name}`;
}

function normalizeExplorerPath(path: string): string {
  return normalizeGitIgnorePath(path);
}

function toExplorerRelativePath(path: string, rootPath?: string): string {
  return rootPath ? toGitIgnoreRelativePath(rootPath, path) : normalizeExplorerPath(path);
}

function basenameForExplorerPath(path: string): string {
  const normalizedPath = normalizeExplorerPath(path);
  const lastSlash = normalizedPath.lastIndexOf('/');
  return lastSlash === -1 ? normalizedPath : normalizedPath.slice(lastSlash + 1);
}

export function isCodeExplorerVisibleEntryName(name: string, options: CodeExplorerVisibilityOptions = {}): boolean {
  const normalized = basenameForExplorerPath(name);
  if (!normalized) return false;

  if (!options.hideConfiguredFiles) return true;

  return !matchesGitIgnorePatterns(normalized, options.hiddenPatterns ?? []);
}

export function isCodeExplorerVisiblePath(path: string, options: CodeExplorerVisibilityOptions = {}, rootPath?: string): boolean {
  const relativePath = toExplorerRelativePath(path, rootPath ?? options.rootPath);
  if (!relativePath) return true;

  if (!options.hideConfiguredFiles) return true;

  return !matchesGitIgnorePatterns(relativePath, options.hiddenPatterns ?? []);
}

export function filterCodeExplorerVisibleNodes(nodes: FileNode[], options: CodeExplorerVisibilityOptions = {}): FileNode[] {
  if (!options.hideConfiguredFiles) return nodes;
  return nodes
    .filter((node) => isCodeExplorerVisiblePath(node.path, options))
    .map((node) => (node.children ? { ...node, children: filterCodeExplorerVisibleNodes(node.children, options) } : node));
}

export function filterCodeExplorerProtectedNodes(
  nodes: FileNode[],
  options: CodeExplorerVisibilityOptions = {},
  isGitIgnoredPath: (path: string) => boolean,
): FileNode[] {
  if (!options.hideConfiguredFiles) return filterCodeExplorerVisibleNodes(nodes, options);
  return filterCodeExplorerVisibleNodes(nodes, options)
    .filter((node) => !isGitIgnoredPath(node.path))
    .map((node) => (node.children ? { ...node, children: filterCodeExplorerProtectedNodes(node.children, options, isGitIgnoredPath) } : node));
}

export function sortCodeExplorerNodes(nodes: FileNode[]): FileNode[] {
  return [...nodes]
    .sort((left, right) => {
      if (left.isDirectory !== right.isDirectory) return left.isDirectory ? -1 : 1;
      return left.name.localeCompare(right.name, undefined, { sensitivity: 'base', numeric: true });
    })
    .map((node) => (node.children ? { ...node, children: sortCodeExplorerNodes(node.children) } : node));
}

export function useFileTree(rootPath: string, visibilityOptions: CodeExplorerVisibilityOptions = {}, workspaceBoundaryRoot?: string) {
  const [tree, setTree] = useState<FileNode[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const treeRef = useRef<FileNode[]>([]);

  useEffect(() => {
    treeRef.current = tree;
  }, [tree]);

  const loadDirectory = useCallback(
    async (dirPath: string): Promise<FileNode[]> => {
      const entries = (await trpcClient.filesystemRouter.listDirectory.query({
        path: dirPath,
        projectRoot: workspaceBoundaryRoot,
      })) as unknown as DirectoryEntry[];
      return entries
        .map((entry) => ({
          name: entry.name,
          path: entry.path ?? joinExplorerPath(dirPath, entry.name),
          isDirectory: entry.isDirectory,
          isExpanded: false,
        }))
        .filter((entry) => isCodeExplorerVisiblePath(entry.path, visibilityOptions, rootPath))
        .sort((left, right) => {
          if (left.isDirectory !== right.isDirectory) return left.isDirectory ? -1 : 1;
          return left.name.localeCompare(right.name, undefined, { sensitivity: 'base', numeric: true });
        });
    },
    [rootPath, visibilityOptions, workspaceBoundaryRoot],
  );

  const loadRoot = useCallback(async () => {
    if (!rootPath) return;
    setIsLoading(true);
    setError(null);
    try {
      const nodes = await loadDirectory(rootPath);
      setTree(nodes);
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
      setTree([]);
    } finally {
      setIsLoading(false);
    }
  }, [rootPath, loadDirectory]);

  const refreshTree = useCallback(async () => {
    if (!rootPath) {
      setTree([]);
      setError(null);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);

    const refreshExpandedNodes = async (nextNodes: FileNode[], previousNodes: FileNode[]): Promise<FileNode[]> => {
      const previousByPath = new Map(previousNodes.map((node) => [node.path, node]));

      return Promise.all(
        nextNodes.map(async (node) => {
          const previousNode = previousByPath.get(node.path);
          if (!node.isDirectory || !previousNode?.isExpanded) return node;

          const children = await loadDirectory(node.path);
          return {
            ...node,
            isExpanded: true,
            isLoading: false,
            children: await refreshExpandedNodes(children, previousNode.children ?? []),
          };
        }),
      );
    };

    try {
      const previousTree = treeRef.current;
      const nodes = await loadDirectory(rootPath);
      setTree(await refreshExpandedNodes(nodes, previousTree));
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
      setTree([]);
    } finally {
      setIsLoading(false);
    }
  }, [rootPath, loadDirectory]);

  useEffect(() => {
    void loadRoot();
  }, [loadRoot]);

  const toggleDirectory = useCallback(
    async (nodePath: string) => {
      const updateNode = (nodes: FileNode[]): FileNode[] =>
        nodes.map((node) => {
          if (node.path === nodePath) return node.isExpanded ? { ...node, isExpanded: false } : { ...node, isExpanded: true, isLoading: true };
          if (node.children) return { ...node, children: updateNode(node.children) };
          return node;
        });
      setTree((prev) => updateNode(prev));

      try {
        setError(null);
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
      } catch (err) {
        setError(err instanceof Error ? err : new Error(String(err)));
        setTree((prev) => {
          const clearLoading = (nodes: FileNode[]): FileNode[] =>
            nodes.map((node) => {
              if (node.path === nodePath) return { ...node, isExpanded: false, isLoading: false };
              if (node.children) return { ...node, children: clearLoading(node.children) };
              return node;
            });
          return clearLoading(prev);
        });
      }
    },
    [loadDirectory],
  );

  return { tree, isLoading, error, loadRoot, refreshTree, toggleDirectory };
}

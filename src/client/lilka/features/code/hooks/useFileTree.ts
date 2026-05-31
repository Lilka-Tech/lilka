import { useCallback, useState } from 'react';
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

export function useFileTree(rootPath: string, visibilityOptions: CodeExplorerVisibilityOptions = {}) {
  const [tree, setTree] = useState<FileNode[]>([]);

  const loadDirectory = useCallback(
    async (dirPath: string): Promise<FileNode[]> => {
      const entries = (await trpcClient.filesystemRouter.listDirectory.query({ path: dirPath })) as DirectoryEntry[];
      return entries
        .map((entry) => ({
          name: entry.name,
          path: joinExplorerPath(dirPath, entry.name),
          isDirectory: entry.isDirectory,
          isExpanded: false,
        }))
        .filter((entry) => isCodeExplorerVisiblePath(entry.path, visibilityOptions, rootPath));
    },
    [rootPath, visibilityOptions],
  );

  const loadRoot = useCallback(async () => {
    if (!rootPath) return;
    const nodes = await loadDirectory(rootPath);
    setTree(nodes);
  }, [rootPath, loadDirectory]);

  const toggleDirectory = useCallback(
    async (nodePath: string) => {
      const updateNode = (nodes: FileNode[]): FileNode[] =>
        nodes.map((node) => {
          if (node.path === nodePath) return node.isExpanded ? { ...node, isExpanded: false } : { ...node, isExpanded: true, isLoading: true };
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

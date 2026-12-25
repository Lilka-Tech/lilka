import { useCallback, useEffect, useRef, useState } from 'react';
import { matchesGitIgnorePatterns, normalizeGitIgnorePath, toGitIgnoreRelativePath } from '@/client/lilka/features/workspace-files/gitIgnorePathMatcher';
import { t as uiText } from '@/client/lilka/i18n';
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
  '!.agents',
  '!.specs',
  // Tool/worktree roots must remain discoverable in the tree even when the
  // optional hidden-files filter is enabled. Their contents are fetched only
  // when the user expands the directory, like every other folder.
  '!.worktrees',
  '!.codex-tmp',
  'node_modules',
  'dist*',
  'output',
  'temp',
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
    .filter((node) => (node.isDirectory && node.name === '.agents') || !isGitIgnoredPath(node.path))
    .map((node) => (node.children ? { ...node, children: filterCodeExplorerProtectedNodes(node.children, options, isGitIgnoredPath) } : node));
}

export function sortCodeExplorerNodes(nodes: FileNode[]): FileNode[] {
  return [...nodes]
    .sort((left, right) => {
      if (left.isDirectory !== right.isDirectory) return left.isDirectory ? -1 : 1;
      if (left.isDirectory && right.isDirectory) {
        if (left.name === '.agents' && right.name !== '.agents') return -1;
        if (right.name === '.agents' && left.name !== '.agents') return 1;
      }
      return left.name.localeCompare(right.name, undefined, { sensitivity: 'base', numeric: true });
    })
    .map((node) => (node.children ? { ...node, children: sortCodeExplorerNodes(node.children) } : node));
}

export function findFileNodeByPath(nodes: FileNode[], path: string): FileNode | null {
  for (const node of nodes) {
    if (node.path === path) return node;
    if (node.children) {
      const match = findFileNodeByPath(node.children, path);
      if (match) return match;
    }
  }
  return null;
}

/**
 * Returns the parent directory of an absolute filesystem path (POSIX-style). Unlike the
 * gitignore-oriented helpers above, this intentionally keeps a leading slash so it can be
 * compared directly against absolute node/root paths coming from the server.
 */
export function directoryPathForChangedPath(path: string): string {
  const normalized = path.replace(/\/+$/, '');
  const lastSlash = normalized.lastIndexOf('/');
  if (lastSlash <= 0) return normalized.startsWith('/') ? '/' : '';
  return normalized.slice(0, lastSlash);
}

/** Deduplicated set of directories that may need relisting given a batch of changed paths. */
export function collectChangedDirectories(changedPaths: string[]): Set<string> {
  const directories = new Set<string>();
  for (const changedPath of changedPaths) {
    directories.add(directoryPathForChangedPath(changedPath));
  }
  return directories;
}

/**
 * Walks the already-loaded tree and returns the paths of expanded directories that are
 * both loaded client-side and present in `dirsToRefresh`. Collapsed/never-expanded folders
 * are skipped: they will be fetched fresh whenever the user actually expands them.
 */
export function collectExpandedDirectoriesToRefresh(nodes: FileNode[], dirsToRefresh: Set<string>, results: string[] = []): string[] {
  for (const node of nodes) {
    if (!node.isDirectory) continue;
    if (node.isExpanded && dirsToRefresh.has(node.path)) results.push(node.path);
    if (node.children) collectExpandedDirectoriesToRefresh(node.children, dirsToRefresh, results);
  }
  return results;
}

/** Merges a freshly-loaded listing with the previous one, preserving expansion/children of subfolders. */
export function mergeRefreshedDirectoryChildren(previousChildren: FileNode[], freshChildren: FileNode[]): FileNode[] {
  const previousByPath = new Map(previousChildren.map((node) => [node.path, node]));
  return freshChildren.map((node) => {
    const previous = previousByPath.get(node.path);
    if (!node.isDirectory || !previous?.isExpanded) return node;
    return { ...node, isExpanded: true, isLoading: previous.isLoading ?? false, children: previous.children };
  });
}

/**
 * Applies freshly-fetched listings only to the directories present in `freshChildrenByDir`,
 * leaving every other node (and, crucially, its array/object references) untouched. This is
 * what makes the refresh "surgical": sibling folders are neither refetched nor rebuilt.
 */
export function applyTargetedDirectoryRefresh(nodes: FileNode[], dirsToRefresh: Set<string>, freshChildrenByDir: Map<string, FileNode[]>): FileNode[] {
  let mutated = false;

  const nextNodes = nodes.map((node) => {
    if (!node.isDirectory || !node.children) return node;

    if (node.isExpanded && dirsToRefresh.has(node.path) && freshChildrenByDir.has(node.path)) {
      mutated = true;
      const merged = mergeRefreshedDirectoryChildren(node.children, freshChildrenByDir.get(node.path) as FileNode[]);
      return { ...node, children: applyTargetedDirectoryRefresh(merged, dirsToRefresh, freshChildrenByDir) };
    }

    const nextChildren = applyTargetedDirectoryRefresh(node.children, dirsToRefresh, freshChildrenByDir);
    if (nextChildren === node.children) return node;
    mutated = true;
    return { ...node, children: nextChildren };
  });

  return mutated ? nextNodes : nodes;
}

function formatFileTreeLoadError(err: unknown): Error {
  if (err instanceof Error) {
    if (/Unexpected end of JSON input/i.test(err.message)) {
      return new Error(uiText('code.the.server.returned.an.empty.response.when.listing.files.dafd56'));
    }
    return err;
  }
  return new Error(String(err));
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
      setError(formatFileTreeLoadError(err));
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
      setError(formatFileTreeLoadError(err));
      setTree([]);
    } finally {
      setIsLoading(false);
    }
  }, [rootPath, loadDirectory]);

  useEffect(() => {
    void loadRoot();
  }, [loadRoot]);

  /**
   * Surgical counterpart to `refreshTree`: given the paths actually touched by a watcher
   * event, only relists the directories that contain them (and only if already expanded
   * client-side). Falls back to the full `refreshTree` when `changedPaths` is empty (i.e.
   * the watcher could not determine which paths changed).
   */
  const refreshPaths = useCallback(
    async (changedPaths: string[]) => {
      if (!rootPath) return;
      if (changedPaths.length === 0) {
        await refreshTree();
        return;
      }

      const dirsToRefresh = collectChangedDirectories(changedPaths);
      const currentTree = treeRef.current;
      const nestedDirsToFetch = collectExpandedDirectoriesToRefresh(currentTree, dirsToRefresh);
      const shouldRefreshRoot = dirsToRefresh.has(rootPath);
      const dirsToFetch = shouldRefreshRoot ? [rootPath, ...nestedDirsToFetch] : nestedDirsToFetch;
      if (dirsToFetch.length === 0) return;

      try {
        setError(null);
        const freshChildrenByDir = new Map<string, FileNode[]>();
        await Promise.all(
          dirsToFetch.map(async (dirPath) => {
            freshChildrenByDir.set(dirPath, await loadDirectory(dirPath));
          }),
        );

        setTree((prev) => {
          const rootMerged = shouldRefreshRoot ? mergeRefreshedDirectoryChildren(prev, freshChildrenByDir.get(rootPath) ?? []) : prev;
          return applyTargetedDirectoryRefresh(rootMerged, dirsToRefresh, freshChildrenByDir);
        });
      } catch (err) {
        setError(formatFileTreeLoadError(err));
      }
    },
    [rootPath, refreshTree, loadDirectory],
  );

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
        setError(formatFileTreeLoadError(err));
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

  return { tree, isLoading, error, loadRoot, refreshTree, refreshPaths, toggleDirectory };
}

import { useMemo } from 'react';
import {
  isPathIgnoredByGitPaths as matchesIgnoredGitPath,
  normalizeGitIgnorePath,
  toGitIgnoreRelativePath,
} from '@/client/lilka/features/workspace-files/gitIgnorePathMatcher';

export interface GitDecoratedFileNode {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: GitDecoratedFileNode[];
  isExpanded?: boolean;
  isLoading?: boolean;
}

export interface GitStatusVisibilityOptions {
  hideConfiguredFiles?: boolean;
  hiddenPatterns?: string[];
  rootPath?: string;
  isVisiblePath?: (path: string) => boolean;
}

export type GitStatusKind = 'modified' | 'staged' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'ignored';

export interface GitTreeStatus {
  kind: GitStatusKind;
  label: string;
  title: string;
  color: string;
}

export type GitStatusEntry = {
  path: string;
  originalPath?: string;
  indexStatus: string;
  workStatus: string;
  staged: boolean;
  unstaged: boolean;
  ignored: boolean;
};

export interface GitStatusDecorationSnapshot {
  deletedChildrenForPath: (path: string) => GitDecoratedFileNode[];
  deletedNodesByParent: Map<string, GitDecoratedFileNode[]>;
  isGitIgnoredPath: (path: string) => boolean;
  statusForPath: (path: string, isDirectory: boolean) => GitTreeStatus | null;
}

export const GIT_STATUS_META: Record<GitStatusKind, GitTreeStatus> = {
  modified: { kind: 'modified', label: 'M', title: 'Modified', color: 'var(--lk-run)' },
  staged: { kind: 'staged', label: 'S', title: 'Staged', color: 'var(--lk-ok)' },
  added: { kind: 'added', label: 'A', title: 'Added', color: 'var(--lk-ok)' },
  deleted: { kind: 'deleted', label: 'D', title: 'Deleted', color: 'var(--lk-err)' },
  renamed: { kind: 'renamed', label: 'R', title: 'Renamed', color: 'var(--lk-accent)' },
  untracked: { kind: 'untracked', label: 'U', title: 'Untracked', color: 'var(--lk-accent)' },
  ignored: { kind: 'ignored', label: 'I', title: 'Ignored by .gitignore', color: 'var(--lk-fg-4)' },
};

const GIT_STATUS_PRIORITY: Record<GitStatusKind, number> = {
  deleted: 6,
  renamed: 5,
  staged: 4,
  added: 3,
  untracked: 2,
  modified: 1,
  ignored: 0,
};

export function normalizeGitPath(relativePath: string): string {
  return normalizeGitIgnorePath(relativePath);
}

export function toRelativePath(rootPath: string, absolutePath: string): string {
  return toGitIgnoreRelativePath(rootPath, absolutePath);
}

export function statusKindForEntry(entry: GitStatusEntry): GitStatusKind {
  if (entry.ignored || entry.indexStatus === '!' || entry.workStatus === '!') return 'ignored';
  if (entry.indexStatus === '?' || entry.workStatus === '?') return 'untracked';
  if (entry.indexStatus === 'D' || entry.workStatus === 'D') return 'deleted';
  if (entry.indexStatus === 'R' || entry.workStatus === 'R') return 'renamed';
  if (entry.indexStatus === 'A' || entry.workStatus === 'A') return 'added';
  if (entry.staged) return 'staged';
  return 'modified';
}

function parentPath(relativePath: string): string {
  const lastSlash = relativePath.lastIndexOf('/');
  return lastSlash === -1 ? '' : relativePath.slice(0, lastSlash);
}

function fileName(relativePath: string): string {
  const lastSlash = relativePath.lastIndexOf('/');
  return lastSlash === -1 ? relativePath : relativePath.slice(lastSlash + 1);
}

function joinGitRootPath(projectRoot: string, relativePath: string): string {
  const normalizedRoot = projectRoot.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!normalizedRoot) return relativePath;
  if (normalizedRoot === '/') return `/${relativePath}`;
  return `${normalizedRoot}/${relativePath}`;
}

function pickHigherPriorityStatus(current: GitTreeStatus | null, next: GitTreeStatus): GitTreeStatus {
  if (!current) return next;
  return GIT_STATUS_PRIORITY[next.kind] > GIT_STATUS_PRIORITY[current.kind] ? next : current;
}

function addStatus(statuses: Map<string, GitTreeStatus>, path: string, status: GitTreeStatus): void {
  if (!path) return;
  statuses.set(path, pickHigherPriorityStatus(statuses.get(path) ?? null, status));
}

function addAncestorStatuses(statuses: Map<string, GitTreeStatus>, relativePath: string, status: GitTreeStatus): void {
  let parent = parentPath(relativePath);
  while (parent) {
    addStatus(statuses, parent, status);
    parent = parentPath(parent);
  }
}

function statusForAncestor(status: GitTreeStatus): GitTreeStatus {
  return status.kind === 'deleted' ? GIT_STATUS_META.modified : status;
}

function buildDeletedNodesByParent(
  projectRoot: string,
  statusEntries: GitStatusEntry[],
  visibilityOptions: GitStatusVisibilityOptions,
): Map<string, GitDecoratedFileNode[]> {
  const nodesByParent = new Map<string, GitDecoratedFileNode[]>();
  for (const entry of statusEntries) {
    if (statusKindForEntry(entry) !== 'deleted') continue;
    const normalizedPath = normalizeGitPath(entry.path);
    const name = fileName(normalizedPath);
    if (visibilityOptions.isVisiblePath && !visibilityOptions.isVisiblePath(joinGitRootPath(projectRoot, normalizedPath))) continue;
    const parent = parentPath(normalizedPath);
    const nodes = nodesByParent.get(parent) ?? [];
    nodes.push({
      name,
      path: joinGitRootPath(projectRoot, normalizedPath),
      isDirectory: false,
    });
    nodesByParent.set(parent, nodes);
  }
  return nodesByParent;
}

export function isPathIgnoredByGitPaths(relativePath: string, ignoredPaths: Iterable<string>): boolean {
  return matchesIgnoredGitPath(relativePath, ignoredPaths);
}

export function createGitStatusDecorationSnapshot(
  projectRoot: string,
  statusEntries: GitStatusEntry[],
  ignoredPaths: string[],
  visibilityOptions: GitStatusVisibilityOptions,
): GitStatusDecorationSnapshot {
  const exactStatusByPath = new Map<string, GitTreeStatus>();
  for (const entry of statusEntries) {
    const normalizedPath = normalizeGitPath(entry.path);
    addStatus(exactStatusByPath, normalizedPath, GIT_STATUS_META[statusKindForEntry(entry)]);
  }
  for (const path of ignoredPaths) {
    addStatus(exactStatusByPath, normalizeGitPath(path), GIT_STATUS_META.ignored);
  }

  const ancestorStatusByPath = new Map<string, GitTreeStatus>();
  for (const [changedPath, changedStatus] of exactStatusByPath) {
    if (changedStatus.kind === 'ignored') continue;
    addAncestorStatuses(ancestorStatusByPath, changedPath, statusForAncestor(changedStatus));
  }

  const ignoredPathSet = new Set(
    [...ignoredPaths, ...statusEntries.filter((entry) => statusKindForEntry(entry) === 'ignored').map((entry) => entry.path)].map(normalizeGitPath),
  );
  const deletedNodesByParent = buildDeletedNodesByParent(projectRoot, statusEntries, visibilityOptions);

  const statusForRelativePath = (relativePath: string, isDirectory: boolean): GitTreeStatus | null => {
    const normalizedPath = normalizeGitPath(relativePath);
    const exact = exactStatusByPath.get(normalizedPath) ?? null;
    const ignored = isPathIgnoredByGitPaths(normalizedPath, ignoredPathSet) ? GIT_STATUS_META.ignored : null;
    if (!isDirectory) return exact ?? ignored;
    const ancestor = ancestorStatusByPath.get(normalizedPath) ?? null;
    return ancestor ? pickHigherPriorityStatus(exact ?? ignored, ancestor) : (exact ?? ignored);
  };

  const statusForPath = (path: string, isDirectory: boolean): GitTreeStatus | null => statusForRelativePath(toRelativePath(projectRoot, path), isDirectory);
  const isGitIgnoredPath = (path: string): boolean => isPathIgnoredByGitPaths(toRelativePath(projectRoot, path), ignoredPathSet);
  const deletedChildrenForPath = (path: string): GitDecoratedFileNode[] => deletedNodesByParent.get(toRelativePath(projectRoot, path)) ?? [];

  return { deletedChildrenForPath, deletedNodesByParent, isGitIgnoredPath, statusForPath };
}

export function useGitStatusDecorations(
  projectRoot: string,
  statusEntries: GitStatusEntry[],
  ignoredPaths: string[],
  visibilityOptions: GitStatusVisibilityOptions,
) {
  return useMemo(
    () => createGitStatusDecorationSnapshot(projectRoot, statusEntries, ignoredPaths, visibilityOptions),
    [ignoredPaths, projectRoot, statusEntries, visibilityOptions],
  );
}

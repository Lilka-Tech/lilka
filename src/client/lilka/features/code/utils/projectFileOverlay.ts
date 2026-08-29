import type { FileNode } from '@/client/lilka/features/code/hooks/useFileTree';
import { isScopeIntegrated } from '@/client/lilka/features/code/utils/scopeIntegration';
import type { FileChangeStatus } from '@/server/lilka/conversation-changes/domain/types/file-change.types';

export type ProjectScopeSummary = {
  id: string;
  tigRootId?: string | null;
  label: string;
  status: string;
  statusReason?: string | null;
  readOnly: boolean;
  pendingFeedback: boolean;
  workspacePath: string | null;
  owner: { kind: 'agency_task'; taskId: string } | { kind: 'agent_run'; agentId: string; conversationId: string; generationRunId: string }
    | { kind: 'user_terminal'; terminalSessionId: string };
  repositories: Array<{
    repositoryId: string;
    repositoryRelativePath: string;
    workspacePath?: string | null;
    changedFiles: string[];
  }>;
  changedFiles: string[];
  fileCount?: number;
  integratedAt?: string | Date | null;
  lastMeaningfulActivityAt?: string | Date;
  updatedAt?: string | Date;
};

export interface ProjectFileOverlayEntry {
  scopeId: string;
  scopeLabel: string;
  ownerKind: 'agency_task' | 'agent_run' | 'user_terminal';
  normalizedPath: string;
  displayAbsolutePath: string;
  worktreeAbsolutePath: string;
  status: FileChangeStatus;
  readOnly: boolean;
}

export interface ProjectFileOpenTarget {
  displayAbsolutePath: string;
  worktreeAbsolutePath: string;
  scopeId: string;
  scopeLabel: string;
  ownerKind: 'agency_task' | 'agent_run' | 'user_terminal';
  normalizedPath: string;
}

export interface ProjectFileConflict {
  normalizedPath: string;
  entries: ProjectFileOverlayEntry[];
}

function scopeIsIntegrated(scope: ProjectScopeSummary): boolean {
  return isScopeIntegrated(scope);
}

function normalizeRelativePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

export function normalizedPathFromAbsolute(absolutePath: string, projectRoot: string): string {
  const normalizedRoot = projectRoot.replace(/\/+$/, '');
  if (!absolutePath.startsWith(normalizedRoot)) return normalizeRelativePath(absolutePath);
  return normalizeRelativePath(absolutePath.slice(normalizedRoot.length).replace(/^\//, ''));
}

function joinPath(root: string, ...segments: string[]): string {
  const normalizedRoot = root.replace(/\/+$/, '');
  const tail = segments
    .filter(Boolean)
    .map((segment) => segment.replace(/^\/+|\/+$/g, ''))
    .join('/');
  return tail ? `${normalizedRoot}/${tail}` : normalizedRoot;
}

function inferChangeStatus(_path: string): FileChangeStatus {
  return 'modified';
}

function repositoryWorkspacePath(scope: ProjectScopeSummary, repositoryRelativePath: string | null): string | null {
  if (repositoryRelativePath && repositoryRelativePath !== '.') {
    const repository = scope.repositories.find((item) => item.repositoryRelativePath === repositoryRelativePath);
    if (repository?.workspacePath) return repository.workspacePath;
  }
  return scope.workspacePath;
}

function splitCompositePath(normalizedPath: string, scope: ProjectScopeSummary): { repositoryRelativePath: string | null; filePath: string } {
  if (scope.repositories.length <= 1) {
    return { repositoryRelativePath: scope.repositories[0]?.repositoryRelativePath ?? null, filePath: normalizedPath };
  }
  const match = [...scope.repositories]
    .sort((left, right) => right.repositoryRelativePath.length - left.repositoryRelativePath.length)
    .find((repository) => {
      const prefix = normalizeRelativePath(repository.repositoryRelativePath);
      return prefix === '.' ? normalizedPath.length > 0 : normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`);
    });
  if (!match) return { repositoryRelativePath: null, filePath: normalizedPath };
  const prefix = normalizeRelativePath(match.repositoryRelativePath);
  if (prefix === '.') return { repositoryRelativePath: '.', filePath: normalizedPath };
  return {
    repositoryRelativePath: prefix,
    filePath: normalizedPath.slice(prefix.length + 1),
  };
}

export function countUniqueOverlayPaths(entries: ProjectFileOverlayEntry[]): number {
  return new Set(entries.map((entry) => entry.normalizedPath)).size;
}

export function buildOverlayEntries(scopes: ProjectScopeSummary[], projectRoot: string): ProjectFileOverlayEntry[] {
  const entries: ProjectFileOverlayEntry[] = [];
  for (const scope of scopes) {
    if (scope.readOnly || scopeIsIntegrated(scope)) continue;
    const changedPaths = scope.changedFiles.length
      ? scope.changedFiles
      : scope.repositories.flatMap((repository) =>
          repository.changedFiles.map((file) => (repository.repositoryRelativePath === '.' ? file : `${repository.repositoryRelativePath}/${file}`)),
        );
    for (const rawPath of changedPaths) {
      const normalizedPath = normalizeRelativePath(rawPath);
      if (!normalizedPath) continue;
      const { repositoryRelativePath, filePath } = splitCompositePath(normalizedPath, scope);
      const workspacePath = repositoryWorkspacePath(scope, repositoryRelativePath);
      if (!workspacePath) continue;
      entries.push({
        scopeId: scope.id,
        scopeLabel: scope.label,
        ownerKind: scope.owner.kind,
        normalizedPath,
        displayAbsolutePath: joinPath(projectRoot, normalizedPath),
        worktreeAbsolutePath: joinPath(workspacePath, filePath),
        status: inferChangeStatus(normalizedPath),
        readOnly: scope.readOnly,
      });
    }
  }
  return entries;
}

export function detectPathConflicts(entries: ProjectFileOverlayEntry[]): Map<string, ProjectFileConflict> {
  const grouped = new Map<string, ProjectFileOverlayEntry[]>();
  for (const entry of entries) {
    const bucket = grouped.get(entry.normalizedPath) ?? [];
    bucket.push(entry);
    grouped.set(entry.normalizedPath, bucket);
  }
  const conflicts = new Map<string, ProjectFileConflict>();
  for (const [normalizedPath, bucket] of grouped) {
    const uniqueScopes = new Map(bucket.map((entry) => [entry.scopeId, entry]));
    if (uniqueScopes.size < 2) continue;
    conflicts.set(normalizedPath, { normalizedPath, entries: [...uniqueScopes.values()] });
  }
  return conflicts;
}

export function overlayEntriesForNormalizedPath(entries: ProjectFileOverlayEntry[], normalizedPath: string): ProjectFileOverlayEntry[] {
  return entries.filter((entry) => entry.normalizedPath === normalizedPath);
}

export function overlayEntryToOpenTarget(entry: ProjectFileOverlayEntry): ProjectFileOpenTarget {
  return {
    displayAbsolutePath: entry.displayAbsolutePath,
    worktreeAbsolutePath: entry.worktreeAbsolutePath,
    scopeId: entry.scopeId,
    scopeLabel: entry.scopeLabel,
    ownerKind: entry.ownerKind,
    normalizedPath: entry.normalizedPath,
  };
}

export function resolveScopesForPathDiff(
  conflict: ProjectFileConflict | null,
  pathEntries: ProjectFileOverlayEntry[],
  pendingScopes: ProjectScopeSummary[],
  activeScopeId: string | null,
): ProjectScopeSummary[] {
  if (conflict) {
    return conflict.entries
      .map((entry) => pendingScopes.find((scope) => scope.id === entry.scopeId))
      .filter((scope): scope is ProjectScopeSummary => Boolean(scope));
  }

  const scopeIds = [...new Set(pathEntries.map((entry) => entry.scopeId))];
  if (scopeIds.length > 0) {
    return scopeIds.map((scopeId) => pendingScopes.find((scope) => scope.id === scopeId)).filter((scope): scope is ProjectScopeSummary => Boolean(scope));
  }

  const preferred = activeScopeId ? pendingScopes.find((scope) => scope.id === activeScopeId) : null;
  return preferred ? [preferred] : [];
}

export function resolveOpenTarget(
  absolutePath: string,
  projectRoot: string,
  entries: ProjectFileOverlayEntry[],
  preferredScopeId?: string | null,
): ProjectFileOpenTarget | null {
  const lookupPath = normalizedPathFromAbsolute(absolutePath, projectRoot);
  const matches = entries.filter((entry) => entry.normalizedPath === lookupPath || entry.displayAbsolutePath === absolutePath);
  if (!matches.length) return null;
  if (matches.length > 1) {
    const preferred = preferredScopeId ? matches.find((entry) => entry.scopeId === preferredScopeId) : null;
    if (!preferred) return null;
    return {
      displayAbsolutePath: preferred.displayAbsolutePath,
      worktreeAbsolutePath: preferred.worktreeAbsolutePath,
      scopeId: preferred.scopeId,
      scopeLabel: preferred.scopeLabel,
      ownerKind: preferred.ownerKind,
      normalizedPath: preferred.normalizedPath,
    };
  }
  const selected = matches[0];
  if (!selected) return null;
  return {
    displayAbsolutePath: selected.displayAbsolutePath,
    worktreeAbsolutePath: selected.worktreeAbsolutePath,
    scopeId: selected.scopeId,
    scopeLabel: selected.scopeLabel,
    ownerKind: selected.ownerKind,
    normalizedPath: selected.normalizedPath,
  };
}

function ensureDirectory(nodes: FileNode[], absolutePath: string, projectRoot: string): FileNode[] {
  const relative = normalizeRelativePath(absolutePath.slice(projectRoot.replace(/\/+$/, '').length).replace(/^\//, ''));
  if (!relative) return nodes;
  const segments = relative.split('/');
  const walk = (currentNodes: FileNode[], depth: number): FileNode[] => {
    const segment = segments[depth];
    if (!segment) return currentNodes;
    const nextPath = joinPath(projectRoot, ...segments.slice(0, depth + 1));
    const isLeaf = depth === segments.length - 1;
    const existingIndex = currentNodes.findIndex((node) => node.path === nextPath);
    if (isLeaf) {
      if (existingIndex >= 0) return currentNodes;
      return [...currentNodes, { name: segment, path: nextPath, isDirectory: false }];
    }
    if (existingIndex >= 0) {
      const existing = currentNodes[existingIndex];
      if (!existing.isDirectory) return currentNodes;
      const children = walk(existing.children ?? [], depth + 1);
      return currentNodes.map((node, index) => (index === existingIndex ? { ...existing, isDirectory: true, isExpanded: true, children } : node));
    }
    const childNodes = walk([], depth + 1);
    return [...currentNodes, { name: segment, path: nextPath, isDirectory: true, isExpanded: true, children: childNodes }];
  };
  return walk(nodes, 0);
}

export function mergeOverlayIntoFileTree(tree: FileNode[], entries: ProjectFileOverlayEntry[], projectRoot: string): FileNode[] {
  if (!entries.length) return tree;
  let nextTree = tree;
  for (const entry of entries) {
    nextTree = ensureDirectory(nextTree, entry.displayAbsolutePath, projectRoot);
  }
  return nextTree;
}

export function overlayEntriesToChangeList(
  entries: ProjectFileOverlayEntry[],
): Array<{ path: string; workspaceRelativePath: string; status: FileChangeStatus }> {
  return entries.map((entry) => ({
    path: entry.normalizedPath,
    workspaceRelativePath: entry.normalizedPath,
    status: entry.status,
  }));
}

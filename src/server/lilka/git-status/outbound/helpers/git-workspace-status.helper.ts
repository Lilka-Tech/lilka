import path from 'node:path';
import type { GitStatusEntry } from '../../domain/entities/git-status.entity';

export function prefixGitPaths(workspaceRoot: string, repoRoot: string, relativePaths: string[]): string[] {
  const normalizedWorkspace = path.resolve(workspaceRoot);
  const normalizedRepo = path.resolve(repoRoot);

  return relativePaths.map((entry) => toWorkspaceRelativePath(normalizedWorkspace, normalizedRepo, entry));
}

function toWorkspaceRelativePath(workspaceRoot: string, repoRoot: string, repoRelativePath: string): string {
  const normalizedRepoRelativePath = repoRelativePath.replace(/\\/g, '/');
  const hadTrailingSlash = normalizedRepoRelativePath.endsWith('/');
  const absolutePath = path.join(repoRoot, normalizedRepoRelativePath.replace(/\/+$/, '') || '.');
  let relative = path.relative(workspaceRoot, absolutePath).replace(/\\/g, '/').replace(/\/+/g, '/');
  if (hadTrailingSlash && relative && !relative.endsWith('/')) relative += '/';
  return relative;
}

export function prefixGitStatusEntries(workspaceRoot: string, repoRoot: string, entries: GitStatusEntry[]): GitStatusEntry[] {
  const normalizedWorkspace = path.resolve(workspaceRoot);
  const normalizedRepo = path.resolve(repoRoot);

  return entries.map((entry) => ({
    ...entry,
    path: toWorkspaceRelativePath(normalizedWorkspace, normalizedRepo, entry.path),
    originalPath: entry.originalPath
      ? toWorkspaceRelativePath(normalizedWorkspace, normalizedRepo, entry.originalPath)
      : undefined,
  }));
}

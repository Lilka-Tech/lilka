import type { FileChangeEntry } from '@/server/lilka/conversation-changes/domain/types/file-change.types';

function normalizeRelativePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

export function candidatePathsForChange(change: FileChangeEntry): string[] {
  const joined = change.repositoryRelativePath && change.repositoryRelativePath !== '.' ? `${change.repositoryRelativePath}/${change.path}` : change.path;
  const paths = [change.path, change.workspaceRelativePath, change.repositoryRelativePath, joined, change.oldPath].filter((path): path is string =>
    Boolean(path),
  );
  return [...new Set(paths.map(normalizeRelativePath))];
}

export function changeMatchesPath(change: FileChangeEntry, normalizedPath: string): boolean {
  const target = normalizeRelativePath(normalizedPath);
  return candidatePathsForChange(change).some((candidate) => candidate === target || candidate.endsWith(`/${target}`) || target.endsWith(`/${candidate}`));
}

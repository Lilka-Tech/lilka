import { join } from 'node:path';
import type { ChangeScopeEntity } from '../entities/change-scope.entity';
import type { ChangeScopeRepositoryEntity } from '../entities/change-scope-repository.entity';

function normalizeRelativePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

/** Resolves the absolute worktree path for a project-relative file inside a change scope. */
export function resolveScopeWorkspaceFilePath(
  scope: Pick<ChangeScopeEntity, 'workspacePath'>,
  repositories: Pick<ChangeScopeRepositoryEntity, 'repositoryRelativePath' | 'workspacePath'>[],
  normalizedPath: string,
): string {
  const filePath = normalizeRelativePath(normalizedPath);
  if (!filePath) throw new Error('File path is required.');

  if (repositories.length > 0) {
    const match = [...repositories]
      .sort((left, right) => right.repositoryRelativePath.length - left.repositoryRelativePath.length)
      .find((repository) => {
        const prefix = normalizeRelativePath(repository.repositoryRelativePath);
        return prefix === '.' ? filePath.length > 0 : filePath === prefix || filePath.startsWith(`${prefix}/`);
      });
    if (match?.workspacePath) {
      const prefix = normalizeRelativePath(match.repositoryRelativePath);
      const relativeFile = prefix === '.' ? filePath : filePath.slice(prefix.length + 1);
      return join(match.workspacePath, relativeFile);
    }
  }

  if (!scope.workspacePath) throw new Error('Change scope has no workspace path.');
  return join(scope.workspacePath, filePath);
}

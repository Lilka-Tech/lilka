/** True when the project folder has Git at the root or in direct-child repositories. */
export function projectHasGitWorkspace(project?: { gitRepositories?: string[]; workspaceKind?: string | null } | null): boolean {
  if (!project) return false;
  if ((project.gitRepositories?.length ?? 0) > 0) return true;
  return project.workspaceKind === 'repository_container' || project.workspaceKind === 'single_repository';
}

export function repositoryFolderLabel(repositoryRelativePath: string): string {
  const normalized = repositoryRelativePath.trim();
  return normalized && normalized !== '.' ? normalized : '.';
}

/** A single child repository still needs folder context inside its parent project. */
export function workspaceRepositoryFolderLabel(repositories: ReadonlyArray<{ repositoryRelativePath: string }>): string {
  return repositories
    .map((repository) => repositoryFolderLabel(repository.repositoryRelativePath))
    .filter((label) => label !== '.')
    .join(' · ');
}

export function workspaceNeedsRepositoryPicker(repositories: ReadonlyArray<{ repositoryRelativePath: string }>): boolean {
  return repositories.length > 1 || Boolean(workspaceRepositoryFolderLabel(repositories));
}

export function resolveWorkspaceRepository<T extends { repositoryPath: string }>(repositories: ReadonlyArray<T>, requestedPath: string | null): T | null {
  return repositories.find((repository) => repository.repositoryPath === requestedPath) ?? repositories[0] ?? null;
}

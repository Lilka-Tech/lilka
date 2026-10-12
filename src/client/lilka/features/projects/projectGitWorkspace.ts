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

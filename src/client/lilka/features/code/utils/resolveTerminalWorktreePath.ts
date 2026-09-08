type ListedWorktree = { worktreePath: string; isMain: boolean; branch: string };

export type ListedRepository = { repositoryPath?: string; worktrees: ListedWorktree[] };

/** Pick the project container folder for Code/Files when repositories live inside it. */
export function resolveCodeExplorerRoot(input: {
  preferredWorktreePath?: string | null;
  projectRoot?: string;
  projectFolderPath?: string | null;
  repositories?: ListedRepository[];
}): string | undefined {
  return resolveProjectFolderPath(input);
}

/** Pick the cwd for an interactive terminal so it matches the configured project folder. */
export function resolveTerminalWorktreePath(input: {
  preferredWorktreePath?: string | null;
  projectRoot?: string;
  projectFolderPath?: string | null;
  repositories?: ListedRepository[];
}): string | undefined {
  return resolveProjectFolderPath(input);
}

/** Shared resolver for explorer roots and interactive terminal cwd in composite workspaces. */
export function resolveProjectFolderPath(input: {
  preferredWorktreePath?: string | null;
  projectRoot?: string;
  projectFolderPath?: string | null;
  repositories?: ListedRepository[];
}): string | undefined {
  const projectFolder = (input.projectFolderPath ?? input.projectRoot)?.trim();
  const repositories = input.repositories ?? [];
  const repositoryCount = repositories.length;
  const nestedInProjectFolder =
    Boolean(projectFolder) &&
    repositories.some((repository) => {
      const repositoryPath = repository.repositoryPath?.trim();
      if (repositoryPath && repositoryPath !== projectFolder) return true;
      return repository.worktrees.some((worktree) => {
        const checkout = worktree.worktreePath.trim();
        return checkout !== projectFolder && checkout.startsWith(`${projectFolder}/`);
      });
    });

  if (projectFolder && (repositoryCount > 1 || nestedInProjectFolder)) {
    return projectFolder;
  }

  const preferred = input.preferredWorktreePath?.trim();
  if (preferred) return preferred;

  const worktrees = input.repositories?.flatMap((repository) => repository.worktrees) ?? [];
  const mainForRoot = input.projectRoot?.trim()
    ? worktrees.find((worktree) => worktree.isMain && worktree.worktreePath === input.projectRoot?.trim())
    : undefined;
  if (mainForRoot) return mainForRoot.worktreePath;

  const main = worktrees.find((worktree) => worktree.isMain);
  if (main) return main.worktreePath;

  if (worktrees.length === 1) return worktrees[0]?.worktreePath;

  const projectRoot = input.projectRoot?.trim();
  if (projectRoot) {
    const exact = worktrees.find((worktree) => worktree.worktreePath === projectRoot);
    if (exact) return exact.worktreePath;
  }

  return worktrees[0]?.worktreePath ?? projectRoot;
}

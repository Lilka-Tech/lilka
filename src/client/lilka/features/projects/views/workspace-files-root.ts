import { type ListedRepository, resolveCodeExplorerRoot } from '@/client/lilka/features/code/utils/resolveTerminalWorktreePath';
import { resolveWorkspaceRepository } from '../projectGitWorkspace';

type Repository = ListedRepository & { repositoryPath: string };

/** Only a checkout present in the server catalog can replace the configured project boundary. */
export function resolveWorkspaceFilesRoot(input: {
  localFolderPath: string;
  repositories?: Repository[];
  selection?: { members: Array<{ repositoryPath: string; worktreePath: string }> } | null;
  requestedRepositoryPath?: string | null;
}): { root: string; boundaryRoot: string } {
  const repository = resolveWorkspaceRepository(input.repositories ?? [], input.requestedRepositoryPath ?? null);
  const member = input.selection?.members.find((member) => member.repositoryPath === repository?.repositoryPath);
  const checkout = repository?.worktrees.find((checkout) => checkout.worktreePath === member?.worktreePath);
  if (checkout && !checkout.isMain) return { root: checkout.worktreePath, boundaryRoot: checkout.worktreePath };
  return {
    root:
      resolveCodeExplorerRoot({
        projectFolderPath: input.localFolderPath,
        projectRoot: input.localFolderPath,
        preferredWorktreePath: input.localFolderPath,
        repositories: input.repositories,
      }) ?? input.localFolderPath,
    boundaryRoot: input.localFolderPath,
  };
}

export const LILKA_MANAGED_BRANCH_PREFIX = 'lilka/';

/** Branches created for Lilka worktrees (conversations, tasks, composite workspaces). */
export function isUserFacingGitBranch(branch: string): boolean {
  return branch.length > 0 && !branch.startsWith(LILKA_MANAGED_BRANCH_PREFIX);
}

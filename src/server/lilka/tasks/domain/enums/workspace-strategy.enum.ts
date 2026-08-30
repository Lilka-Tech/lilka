/** How a task selects its checkout or worktree. */
export enum WorkspaceStrategy {
  NEW = 'new',
  INHERIT = 'inherit',
  FORK = 'fork',
}

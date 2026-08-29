/** How a task selects its TIG Root. Sessions are always isolated per scope. */
export enum WorkspaceStrategy {
  NEW = 'new',
  INHERIT = 'inherit',
  FORK = 'fork',
}

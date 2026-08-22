export type ProjectWorkspaceTab = 'broker' | 'code' | 'harness';

export function projectWorkspacePath(projectId: string, tab: ProjectWorkspaceTab): string {
  return `/projects/${projectId}/${tab}`;
}

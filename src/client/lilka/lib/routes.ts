export type ProjectWorkspaceTab = 'work' | 'harness';

export function projectWorkspacePath(projectId: string, tab: ProjectWorkspaceTab): string {
  return `/projects/${projectId}/${tab}`;
}

/** Maps legacy tab segments to the current work surface. */
export function normalizeProjectWorkspaceTab(segment: string | undefined): ProjectWorkspaceTab {
  if (
    segment === 'harness' ||
    segment === 'workshop' ||
    segment === 'settings' ||
    segment === 'memories' ||
    segment === 'providers' ||
    segment === 'recordings'
  ) {
    return 'harness';
  }
  return 'work';
}

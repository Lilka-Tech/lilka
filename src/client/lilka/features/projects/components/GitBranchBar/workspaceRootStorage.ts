export function readActiveWorkspaceRoot(projectId: string, repositoryPath: string): string | null {
  try {
    return window.localStorage.getItem(`lilka:workspace-root:${projectId}:${repositoryPath}`);
  } catch {
    return null;
  }
}

export function writeActiveWorkspaceRoot(projectId: string, repositoryPath: string, rootId: string): void {
  try {
    window.localStorage.setItem(`lilka:workspace-root:${projectId}:${repositoryPath}`, rootId);
  } catch {
    /* storage is an optional UX preference */
  }
  window.dispatchEvent(new CustomEvent('lilka:workspace-root-changed', { detail: { projectId, repositoryPath, rootId } }));
}

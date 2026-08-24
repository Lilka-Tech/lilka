const ACTIVE_REPO_STORAGE_PREFIX = 'lilka:projectActiveGitRepo:';

export function readProjectActiveGitRepo(projectId: string): string | null {
  try {
    return localStorage.getItem(`${ACTIVE_REPO_STORAGE_PREFIX}${projectId}`);
  } catch {
    return null;
  }
}

export function writeProjectActiveGitRepo(projectId: string, repositoryPath: string): void {
  try {
    localStorage.setItem(`${ACTIVE_REPO_STORAGE_PREFIX}${projectId}`, repositoryPath);
  } catch {
    /* ignore */
  }
}

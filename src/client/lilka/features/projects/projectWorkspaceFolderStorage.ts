const KEY_PREFIX = 'lilka:project:';
const KEY_SUFFIX = ':workspaceRoot';

export function readProjectWorkspaceRoot(projectId: string): string {
  if (!projectId) return '';
  try {
    return localStorage.getItem(`${KEY_PREFIX}${projectId}${KEY_SUFFIX}`) ?? '';
  } catch {
    return '';
  }
}

export function writeProjectWorkspaceRoot(projectId: string, path: string): void {
  if (!projectId) return;
  try {
    const key = `${KEY_PREFIX}${projectId}${KEY_SUFFIX}`;
    if (path) localStorage.setItem(key, path);
    else localStorage.removeItem(key);
  } catch {
    /* ignore storage failures */
  }
}

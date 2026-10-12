/** Persistent Electron session partition for the work side browser (per project). */
export const WORK_BROWSER_PARTITION_PREFIX = 'persist:lilka-project-browser:';

/** @deprecated Early work-browser builds; kept for partition detection only. */
export const LEGACY_WORK_BROWSER_PARTITION_PREFIX = 'persist:lilka-browser-';

/**
 * Returns the partition id for a project's embedded browser.
 * The `persist:` prefix stores HTTP cache, cookies, localStorage and IndexedDB on disk
 * under Electron userData (same model as a normal browser profile, scoped per project).
 */
export function getWorkBrowserPartition(projectId: string): string {
  return `${WORK_BROWSER_PARTITION_PREFIX}${projectId}`;
}

export function getLegacyWorkBrowserPartition(projectId: string): string {
  return `${LEGACY_WORK_BROWSER_PARTITION_PREFIX}${projectId}`;
}

export function isWorkBrowserPartition(partition: string): boolean {
  return partition.startsWith(WORK_BROWSER_PARTITION_PREFIX) || partition.startsWith(LEGACY_WORK_BROWSER_PARTITION_PREFIX);
}

export function extractWorkBrowserProjectId(partition: string): string | null {
  if (partition.startsWith(WORK_BROWSER_PARTITION_PREFIX)) {
    const projectId = partition.slice(WORK_BROWSER_PARTITION_PREFIX.length).trim();
    return projectId.length > 0 ? projectId : null;
  }
  if (partition.startsWith(LEGACY_WORK_BROWSER_PARTITION_PREFIX)) {
    const projectId = partition.slice(LEGACY_WORK_BROWSER_PARTITION_PREFIX.length).trim();
    return projectId.length > 0 ? projectId : null;
  }
  return null;
}

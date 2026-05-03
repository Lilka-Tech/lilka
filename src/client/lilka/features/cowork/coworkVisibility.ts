export function normalizeCoworkHiddenPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+$/, '');
}

export function isCoworkPathHidden(path: string, hiddenPaths: ReadonlySet<string>): boolean {
  const normalized = normalizeCoworkHiddenPath(path);
  for (const hiddenPath of hiddenPaths) {
    if (normalized === hiddenPath || normalized.startsWith(`${hiddenPath}/`)) return true;
  }
  return false;
}

export function isCoworkVisiblePath(
  path: string,
  showHiddenPaths: boolean,
  hiddenPaths: ReadonlySet<string>,
  isGitIgnoredPath: (path: string) => boolean,
): boolean {
  return showHiddenPaths || (!isGitIgnoredPath(path) && !isCoworkPathHidden(path, hiddenPaths));
}

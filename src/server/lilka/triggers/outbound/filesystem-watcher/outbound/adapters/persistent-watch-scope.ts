import { realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

const IGNORED_DIRECTORIES = new Set(['node_modules', 'dist', 'build', 'coverage', 'target', '.next', '.nuxt', '.cache']);

/** The explicitly requested root is opt-in, including a dependency/dot directory. */
export function normalizeWatchRoot(folderPath: string): string {
  try {
    return realpathSync(resolve(folderPath));
  } catch {
    return resolve(folderPath);
  }
}

/** Runs inside chokidar's traversal predicate, before ignored directories are read. */
export function isOutsideOrIgnoredWatchPath(root: string, candidate: string): boolean {
  const child = relative(root, resolve(candidate));
  if (!child) return false;
  if (isAbsolute(child) || child === '..' || child.startsWith(`..${sep}`)) return true;
  return child.split(sep).some((segment) => segment.startsWith('.') || IGNORED_DIRECTORIES.has(segment));
}

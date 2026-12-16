import { createHash } from 'node:crypto';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

/** Machine-local directory for new Lilka installations (`~/.config/lilkatech/lilka`). */
export function lilkaInstallationDirectory(home = homedir()): string {
  return path.join(home, '.config', 'lilkatech', 'lilka');
}

/** Resolves the Lilka home. An explicit absolute override always wins. */
export function resolveLilkaDataDirectory(override = process.env.LILKA_DATA_DIR, home = homedir()): string {
  if (override?.trim()) {
    if (!path.isAbsolute(override)) throw new Error('LILKA_DATA_DIR must be an absolute path');
    return path.resolve(override);
  }
  return lilkaInstallationDirectory(home);
}

/**
 * Resolves an isolated per-workspace temporary directory outside the project
 * repository so terminal/ACP child processes never pollute the workspace root
 * with `.agents-tmp`.
 */
export function resolveWorkspaceTempDirectory(workspaceRoot: string, baseTmpDir = tmpdir()): string {
  const normalized = path.resolve(workspaceRoot);
  const digest = createHash('sha256').update(normalized).digest('hex').slice(0, 16);
  return path.join(baseTmpDir, 'lilka-workspace-tmp', digest);
}

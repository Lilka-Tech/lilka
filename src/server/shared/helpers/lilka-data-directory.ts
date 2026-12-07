import { homedir } from 'node:os';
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

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/** Machine-local directory for new Lilka installations (`~/.config/lilkatech/lilka`). */
export function lilkaInstallationDirectory(home = homedir()): string {
  return path.join(home, '.config', 'lilkatech', 'lilka');
}

/** Directory used by installations created before the unified Lilka Tech config root. */
export function legacyLilkaDataDirectory(home = homedir()): string {
  return path.join(home, '.lilka');
}

/**
 * Resolves the Lilka home without migrating existing data.
 *
 * Explicit overrides always win. When no override exists, an installation that
 * already has `~/.lilka` keeps using it; a brand-new installation gets
 * `~/.config/lilkatech/lilka`. If both directories exist, the new one wins.
 */
export function resolveLilkaDataDirectory(override = process.env.LILKA_DATA_DIR, home = homedir()): string {
  if (override?.trim()) {
    if (!path.isAbsolute(override)) throw new Error('LILKA_DATA_DIR must be an absolute path');
    return path.resolve(override);
  }

  const next = lilkaInstallationDirectory(home);
  if (!existsSync(next) && existsSync(legacyLilkaDataDirectory(home))) return legacyLilkaDataDirectory(home);
  return next;
}

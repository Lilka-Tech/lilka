import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { PORTABLE_WORKSPACE_DIRECTORY, type PortableMigrationState } from './portable-root.types';

/** V0 never migrates project `.lilka`; portable authority lives under `.agents` (or a dedicated root). */
export function portableRootIsReady(migrationState: PortableMigrationState): boolean {
  return migrationState === 'migrated' || migrationState === 'incomplete';
}

/** Removes abandoned legacy migration staging files (`.agents.migration.json`, `.agents.stage-*`). */
export async function discardAbandonedLegacyMigrationArtifacts(projectRoot: string): Promise<void> {
  const prefix = `.${PORTABLE_WORKSPACE_DIRECTORY}`;
  for (const entry of await readdir(projectRoot).catch(() => [] as string[])) {
    if (entry === `${prefix}.migration.json` || entry.startsWith(`${prefix}.stage-`)) {
      await rm(join(projectRoot, entry), { recursive: true, force: true });
    }
  }
}

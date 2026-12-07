import type { PortableMigrationState } from './portable-root.types';

/** V0 never migrates project `.lilka`; portable authority lives under `.agents` (or a dedicated root). */
export function portableRootIsReady(migrationState: PortableMigrationState): boolean {
  return migrationState === 'migrated' || migrationState === 'incomplete';
}

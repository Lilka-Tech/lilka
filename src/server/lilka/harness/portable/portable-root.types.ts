export const PORTABLE_ROOT_FORMAT_VERSION = 1 as const;
export const PORTABLE_WORKSPACE_DIRECTORY = '.agents' as const;
export const LEGACY_HARNESS_DIRECTORY = '.lilka' as const;

export type PortableRootMode = 'workspace' | 'dedicated';
export type PortableMigrationState = 'not-required' | 'required' | 'incomplete' | 'migrated';

export interface ResolvedPortableRoot {
  mode: PortableRootMode;
  root: string;
  projectRoot: string;
  repositoryRoot: string;
  ownershipBoundary: string;
  legacyRoot: string | null;
  formatVersion: typeof PORTABLE_ROOT_FORMAT_VERSION;
  migrationState: PortableMigrationState;
}

export interface PortableProjectLocation {
  localFolderPath?: string | null;
  harnessRepositoryPath?: string | null;
}

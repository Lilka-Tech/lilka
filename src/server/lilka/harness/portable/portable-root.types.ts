export const PORTABLE_ROOT_FORMAT_VERSION = 1 as const;
export const PORTABLE_WORKSPACE_DIRECTORY = '.agents' as const;

export type PortableRootMode = 'workspace' | 'dedicated';
export type PortableMigrationState = 'not-required' | 'incomplete' | 'migrated';

export interface ResolvedPortableRoot {
  mode: PortableRootMode;
  root: string;
  projectRoot: string;
  repositoryRoot: string;
  ownershipBoundary: string;
  formatVersion: typeof PORTABLE_ROOT_FORMAT_VERSION;
  migrationState: PortableMigrationState;
}

export interface PortableProjectLocation {
  localFolderPath?: string | null;
  harnessRepositoryPath?: string | null;
}

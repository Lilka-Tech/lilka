import { lstat } from 'node:fs/promises';
import { Injectable } from '@nestjs/common';
import { PortableConfigurationImportService } from '../portable-resources/portable-configuration-import.service';
import { PortableManifestStore } from './portable-manifest.store';
import type { PortableProjectLocation } from './portable-root.types';
import { PortableRootResolver } from './portable-root-resolver.service';

export interface PortableSyncState {
  enabled: boolean;
  mode: 'workspace' | 'dedicated';
  root: string;
  migrationState: 'not-required' | 'required' | 'incomplete' | 'migrated';
  lastReconciledAt: string | null;
  pendingLocalChanges: number;
  pendingFilesystemChanges: number;
  conflicts: number;
  error: string | null;
}

@Injectable()
export class PortableSyncStateService {
  private readonly projectionFailures = new Map<string, { root: string; message: string }>();

  constructor(
    private readonly roots: PortableRootResolver,
    private readonly manifests: PortableManifestStore,
    private readonly configuration: PortableConfigurationImportService,
  ) {}

  recordProjectionFailure(projectId: string, root: string, error: unknown): void {
    this.projectionFailures.set(projectId, { root, message: error instanceof Error ? error.message : String(error) });
  }

  clearProjectionFailure(projectId: string): void {
    this.projectionFailures.delete(projectId);
  }

  async inspect(
    project: PortableProjectLocation & { id?: string },
    enabled: boolean,
    localResources: Array<{ kind: string; id: string; digest: string }> = [],
  ): Promise<PortableSyncState> {
    const location = await this.roots.resolveForProject(project);
    const failure = project.id ? this.projectionFailures.get(project.id) : undefined;
    const projectionError = enabled && failure?.root === location.root ? failure.message : null;
    const exists = await lstat(`${location.root}/lilka.json`)
      .then(() => true)
      .catch(() => false);
    if (!exists)
      return {
        enabled,
        mode: location.mode,
        root: location.root,
        migrationState: location.migrationState,
        lastReconciledAt: null,
        pendingLocalChanges: 0,
        pendingFilesystemChanges: 0,
        conflicts: projectionError ? 1 : 0,
        error: projectionError,
      };
    try {
      const manifest = await this.manifests.read(location.root);
      const files = await this.configuration.inspect(location.root);
      const actual = new Map(files.map((item) => [`${item.kind}:${item.id.toLocaleLowerCase()}`, item.digest]));
      const indexed = new Map(
        manifest.resources
          .filter((item) => ['instructions', 'skill', 'guide', 'agent', 'agency'].includes(item.kind))
          .map((item) => [`${item.kind}:${item.id.toLocaleLowerCase()}`, item.digest]),
      );
      let pendingFilesystemChanges = 0;
      for (const [key, digest] of actual) if (indexed.get(key) !== digest) pendingFilesystemChanges++;
      for (const key of indexed.keys()) if (!actual.has(key)) pendingFilesystemChanges++;
      const recordedConflicts = manifest.extensions['lilka:configuration-conflicts'];
      const conflicts = Array.isArray(recordedConflicts) ? recordedConflicts.length : 0;
      const local = new Map(localResources.map((item) => [`${item.kind}:${item.id.toLocaleLowerCase()}`, item.digest]));
      let pendingLocalChanges = 0;
      for (const [key, digest] of local) if (indexed.get(key) !== digest) pendingLocalChanges++;
      for (const key of indexed.keys()) if (localResources.length && !local.has(key)) pendingLocalChanges++;
      return {
        enabled,
        mode: location.mode,
        root: location.root,
        migrationState: manifest.migration.incomplete ? 'incomplete' : location.migrationState,
        lastReconciledAt: manifest.checkpoint.reconciledAt,
        pendingLocalChanges,
        pendingFilesystemChanges,
        conflicts: Math.max(conflicts, projectionError ? 1 : 0),
        error: projectionError,
      };
    } catch (error) {
      return {
        enabled,
        mode: location.mode,
        root: location.root,
        migrationState: 'incomplete',
        lastReconciledAt: null,
        pendingLocalChanges: 0,
        pendingFilesystemChanges: 0,
        conflicts: 1,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

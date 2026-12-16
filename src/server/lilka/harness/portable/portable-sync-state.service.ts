import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { hasDotAgentsProjectRoot } from '@/server/shared/dotagents/dotagents-project-config.schema';
import { PortableConfigurationImportService } from '../portable-resources/portable-configuration-import.service';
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

/**
 * Inspects the file-first `.agents/` directory directly without any manifest,
 * lockfile, or 3-way reconciliation state. `.agents/` is the source of truth.
 */
@Injectable()
export class PortableSyncStateService {
  private readonly projectionFailures = new Map<string, { root: string; message: string }>();
  private readonly lastSyncedAt = new Map<string, string>();

  constructor(
    private readonly roots: PortableRootResolver,
    private readonly configuration: PortableConfigurationImportService,
  ) {}

  recordProjectionFailure(projectId: string, root: string, error: unknown): void {
    this.projectionFailures.set(projectId, { root, message: error instanceof Error ? error.message : String(error) });
  }

  clearProjectionFailure(projectId: string): void {
    this.projectionFailures.delete(projectId);
  }

  recordSynced(projectId: string, at = new Date().toISOString()): void {
    this.lastSyncedAt.set(projectId, at);
  }

  async inspect(
    project: PortableProjectLocation & { id?: string },
    enabled: boolean,
    localResources: Array<{ kind: string; id: string; digest: string }> = [],
  ): Promise<PortableSyncState> {
    const location = await this.roots.resolveForProject(project);
    const failure = project.id ? this.projectionFailures.get(project.id) : undefined;
    const projectionError = enabled && failure?.root === location.root ? failure.message : null;
    const exists = await hasDotAgentsProjectRoot(location.root);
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
      const files = await this.configuration.inspect(location.root);
      const actual = new Map(files.map((item) => [`${item.kind}:${item.id.toLocaleLowerCase()}`, item.digest]));
      const local = new Map(localResources.map((item) => [`${item.kind}:${item.id.toLocaleLowerCase()}`, item.digest]));
      let pendingFilesystemChanges = 0;
      let pendingLocalChanges = 0;
      if (localResources.length > 0) {
        for (const [key, digest] of actual) if (local.get(key) !== digest) pendingFilesystemChanges++;
        for (const [key, digest] of local) if (actual.get(key) !== digest) pendingLocalChanges++;
      }
      return {
        enabled,
        mode: location.mode,
        root: location.root,
        migrationState: location.migrationState,
        lastReconciledAt: (project.id ? this.lastSyncedAt.get(project.id) : null) ?? null,
        pendingLocalChanges,
        pendingFilesystemChanges,
        conflicts: projectionError ? 1 : 0,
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

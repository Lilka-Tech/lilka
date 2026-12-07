import { access, lstat, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ZodError } from 'zod';
import { HarnessLocationResolver, HarnessRepositoryMode } from '@/server/lilka/harness/application/services/harness-location-resolver.service';
import { HarnessGitStatusService } from '@/server/lilka/harness/domain/services/harness-git-status.service';
import { harnessGit } from '@/server/lilka/harness/domain/services/harness-native-filesystem';
import { PortableDatabaseHistoryImporter } from '@/server/lilka/harness/history/portable-database-history-importer.service';
import { PortableDatabaseHistoryProjector } from '@/server/lilka/harness/history/portable-database-history-projector.service';
import type { PortableManifest } from '@/server/lilka/harness/portable/portable-manifest.schema';
import { PortableManifestStore } from '@/server/lilka/harness/portable/portable-manifest.store';
import { portableRootIsReady } from '@/server/lilka/harness/portable/portable-root.helpers';
import { withPortableRootLock } from '@/server/lilka/harness/portable/portable-root-lock';
import { type PortableSyncState, PortableSyncStateService } from '@/server/lilka/harness/portable/portable-sync-state.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { PortableConfigurationReconciliationService } from '@/server/lilka/harness/portable-resources/portable-configuration-reconciliation.service';
import { KnowledgePortableService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-portable.service';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { UpdateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/update-project.use-case';
import { cloneGitRepository } from '@/server/shared/helpers/git-origin-url.helper';
import { GitWorkspaceKind, inspectGitWorkspace, invalidateGitRepositoryDiscoveryCache, isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import { type HarnessEventV1, HarnessEventV1Schema } from '@/server/shared/schemas/harness-git.schema';
import { ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import { resolveLilkaDataDirectory } from '../../../../shared/helpers/lilka-data-directory';

@Injectable()
export class ProjectHarnessService {
  constructor(
    private readonly updateProject: UpdateProjectUseCase,
    private readonly snapshots: BuildProjectSnapshotUseCase,
    private readonly location: HarnessLocationResolver,
    private readonly gitStatus: HarnessGitStatusService,
    private readonly projects: ProjectRepository,
    @Optional() private readonly portableHistoryImport?: PortableDatabaseHistoryImporter,
    @Optional() private readonly portableHistoryProjection?: PortableDatabaseHistoryProjector,
    @Optional() private readonly portableConfiguration?: PortableConfigurationProjectionService,
    @Optional() private readonly portableManifests?: PortableManifestStore,
    @Optional() private readonly portableConfigurationReconciliation?: PortableConfigurationReconciliationService,
    @Optional() private readonly applySnapshot?: ApplyProjectSnapshotUseCase,
    @Optional() private readonly portableSyncState?: PortableSyncStateService,
    @Optional() @Inject(KnowledgePortableService) private readonly knowledgePortable?: KnowledgePortableService,
  ) {}

  private readonly initializingProjects = new Set<string>();

  async initialize(projectId: string) {
    const portable = await this.location.resolvePortable(projectId);
    return withPortableRootLock(portable.root, () =>
      this.initializeSnapshot(projectId, async () => {
        await this.knowledgePortable?.sync(projectId, portable.root);
        return this.snapshots.execute(projectId, {
          includePortableKnowledge: true,
          automaticSharing: true,
        });
      }),
    );
  }

  private async initializeSnapshot(projectId: string, buildSnapshot: () => Promise<unknown>) {
    if (this.initializingProjects.has(projectId)) throw new ConflictException('A ativação do Harness já está em andamento.');
    this.initializingProjects.add(projectId);
    try {
      const portable = await this.location.resolvePortable(projectId);
      if (portable.migrationState === 'migrated') throw new ConflictException('The project portable root is already configured');
      if (!this.portableManifests || !this.portableConfiguration || !this.portableHistoryProjection)
        throw new ConflictException('Portable Harness services are unavailable');
      const snapshot = ProjectSnapshotSchema.parse(await buildSnapshot());
      const project = portable.project;
      if (project.harnessAdoptionStatus === 'initializing') throw new ConflictException('A ativação anterior do Harness precisa ser recuperada no reinício.');
      const previousStatus = project.harnessAdoptionStatus;
      await this.projects.update(projectId, {
        harnessAdoptionStatus: 'initializing',
        harnessSharingEnabled: false,
      });
      try {
        const interrupted = portable.migrationState === 'incomplete' ? await this.portableManifests.read(portable.root) : null;
        await this.portableManifests.write(
          portable.root,
          {
            ...(interrupted ?? {
              schemaVersion: 1 as const,
              resources: [],
              aliases: {},
              tombstones: [],
              extensions: {},
            }),
            project: { id: projectId, name: project.name },
            migration: {
              source: null,
              sourceVersion: null,
              migratedAt: null,
              backupPath: null,
              incomplete: true,
            },
            checkpoint: interrupted?.checkpoint ?? {
              reconciledAt: null,
              revision: 0,
            },
          },
          { expected: interrupted },
        );
        await this.portableConfiguration.project(portable.root, snapshot);
        const history = await this.portableHistoryProjection.projectProject(portable.root, projectId);
        if (this.portableConfigurationReconciliation) {
          const observedManifest = await this.portableManifests.read(portable.root);
          const indexed = await this.portableConfigurationReconciliation.reconcile(portable.root, snapshot, observedManifest);
          await this.portableManifests.write(
            portable.root,
            {
              ...indexed.manifest,
              migration: { ...indexed.manifest.migration, incomplete: false },
            },
            { expected: observedManifest },
          );
        }
        await this.ensureGitOwnership(portable.root, portable.mode === 'workspace' ? 'project' : 'dedicated');
        await this.portableConfigurationReconciliation?.checkpoint(portable.root, projectId, await this.portableManifests.read(portable.root));
        await this.projects.update(projectId, {
          harnessAdoptionStatus: 'adopted',
          harnessSharingEnabled: true,
        });
        return {
          projectId,
          projectRef: projectId,
          events: history.records,
          status: await this.status(projectId),
        };
      } catch (error) {
        await this.projects.update(projectId, {
          harnessAdoptionStatus: previousStatus,
          harnessSharingEnabled: false,
        });
        throw error;
      }
    } finally {
      this.initializingProjects.delete(projectId);
    }
  }

  async append(projectId: string, input: Omit<HarnessEventV1, 'projectRef'>) {
    await this.assertSharingEnabled(projectId);
    const portable = await this.location.resolvePortable(projectId).catch(() => null);
    if (!portable || !portableRootIsReady(portable.migrationState)) throw new ConflictException('Initialize the project Harness before appending events');
    if (!this.portableHistoryProjection) throw new ConflictException('Portable history projection is unavailable');
    await this.portableHistoryProjection.projectProject(portable.root, projectId);
    const event = HarnessEventV1Schema.parse({
      ...input,
      projectRef: portable.project.id,
    });
    return { path: this.portableEventPath(event), event };
  }

  async status(projectId: string) {
    const portable = await this.location.resolvePortable(projectId).catch(() => null);
    if (!portable) return this.unconfiguredStatus(projectId);
    if (!portableRootIsReady(portable.migrationState)) {
      const git = await this.gitStatus.inspect(portable.root, portable.mode === 'workspace' ? 'project' : 'dedicated');
      return {
        ...git,
        state: 'unconfigured' as const,
        configured: false,
        harnessMode: portable.mode === 'workspace' ? ('project' as const) : ('dedicated' as const),
        harnessPath: portable.root,
        sharingEnabled: Boolean(portable.project.harnessSharingEnabled),
        provenanceMismatch: false,
        originReview: null,
        reconciliation: null,
        portable: {
          migrationState: portable.migrationState,
          root: portable.root,
        },
      };
    }

    const status = await this.gitStatus.inspect(portable.root, portable.mode === 'workspace' ? 'project' : 'dedicated');
    let manifest: PortableManifest | undefined;
    let sync: PortableSyncState | undefined;
    try {
      manifest = await this.portableManifests?.read(portable.root);
      const localResources = this.portableConfigurationReconciliation
        ? await this.portableConfigurationReconciliation.previewSnapshot(
            await this.snapshots.execute(projectId, {
              includePortableKnowledge: true,
              automaticSharing: true,
            }),
          )
        : [];
      sync = await this.portableSyncState?.inspect(portable.project, Boolean(portable.project.harnessSharingEnabled), localResources);
      // An invalid filesystem has already produced a useful diagnostic. Do
      // not inspect it again outside that diagnostic boundary and throw 500.
    } catch (error) {
      if (!this.isPortableInspectionError(error)) throw error;
      sync = {
        enabled: Boolean(portable.project.harnessSharingEnabled),
        mode: portable.mode,
        root: portable.root,
        migrationState: 'incomplete',
        lastReconciledAt: manifest?.checkpoint.reconciledAt ?? null,
        pendingLocalChanges: 0,
        pendingFilesystemChanges: 0,
        conflicts: 1,
        error: error instanceof Error ? error.message : String(error),
      };
    }
    const counts: Record<string, number> = {};
    for (const resource of manifest?.resources ?? []) counts[resource.kind] = (counts[resource.kind] ?? 0) + 1;
    return {
      ...status,
      ...(sync?.error ? { state: 'incompatible' as const, error: sync.error } : {}),
      configured: true,
      sharingEnabled: Boolean(portable.project.harnessSharingEnabled),
      harnessMode: portable.mode === 'workspace' ? ('project' as const) : ('dedicated' as const),
      harnessPath: portable.root,
      provenanceMismatch: false,
      originReview: null,
      manifestVersion: manifest?.schemaVersion ?? 1,
      resourceCounts: counts,
      reconciliation: sync
        ? {
            created: [],
            updated: [],
            archived: [],
            conflicts: [],
            pendingReview: [],
            rejected: [],
            pendingLocalChanges: sync?.pendingLocalChanges,
            pendingFilesystemChanges: sync?.pendingFilesystemChanges,
          }
        : null,
      portable: {
        migrationState: portable.migrationState,
        root: portable.root,
        sync,
      },
    };
  }

  async reconcile(projectId: string, acpBindings?: Record<string, string>) {
    await this.assertSharingEnabled(projectId);
    const portable = await this.location.resolvePortable(projectId).catch(() => null);
    if (!portable || !portableRootIsReady(portable.migrationState)) throw new ConflictException('Initialize the project Harness before reconciling');
    if (!this.portableHistoryImport || !this.portableConfigurationReconciliation || !this.portableManifests)
      throw new ConflictException('Portable reconciliation services are unavailable');
    return withPortableRootLock(portable.root, async () => {
      await this.knowledgePortable?.sync(projectId, portable.root);
      const configuration = await this.portableConfigurationReconciliation!.synchronize(
        portable.root,
        projectId,
        () =>
          this.snapshots.execute(projectId, {
            includePortableKnowledge: true,
            automaticSharing: true,
          }),
        async (snapshot, removedResources) => {
          if (!this.applySnapshot) throw new ConflictException('Portable configuration importer is unavailable');
          await this.applySnapshot.execute(projectId, snapshot, {
            reviewedHarness: false,
            acpBindings,
            portableDeletions: removedResources,
          });
        },
      );
      const dataRoot = resolveLilkaDataDirectory();
      const imported = await this.portableHistoryImport!.importProject(portable.root, join(dataRoot, 'portable', projectId), projectId);
      return {
        created: [],
        updated: [`conversations:${imported.conversations}`, `agency-tasks:${imported.tasks}`, `journal-records:${imported.records}`],
        archived: [],
        conflicts: configuration.conflicts.map((item) => ({
          path: item.identity,
          message: item.reason,
        })),
        pendingReview: [],
        rejected: [],
      };
    });
  }

  private portableEventPath(event: HarnessEventV1): string {
    const id = event.entityRef.includes(':') ? event.entityRef.slice(event.entityRef.indexOf(':') + 1) : event.entityRef;
    if (event.type === 'conversation') return `conversations/${id}/messages.ndjson`;
    if (event.type === 'task' || event.type === 'task-comment' || event.type === 'trace') return `agency-tasks/${id}.ndjson`;
    return `lilka.json#${event.type}:${event.id}`;
  }

  async setSharing(input: { projectId: string; enabled: boolean }) {
    const portable = await this.location.resolvePortable(input.projectId);
    if (!input.enabled) {
      const configured = await lstat(join(portable.root, 'lilka.json'))
        .then(() => true)
        .catch(() => false);
      await this.projects.update(input.projectId, {
        harnessSharingEnabled: false,
        harnessAdoptionStatus: 'declined',
      });
      return {
        enabled: false,
        preservedHarnessPath: configured ? portable.root : null,
        status: await this.status(input.projectId),
      };
    }
    if (portable.migrationState === 'not-required' || portable.migrationState === 'incomplete') {
      const initialized = await this.initialize(input.projectId);
      return {
        enabled: true,
        preservedHarnessPath: null,
        status: initialized.status,
      };
    }
    await this.projects.update(input.projectId, {
      harnessSharingEnabled: true,
      harnessAdoptionStatus: 'pending_review',
    });
    const result = await this.reconcile(input.projectId);
    await this.projects.update(input.projectId, {
      harnessSharingEnabled: true,
      harnessAdoptionStatus: result.conflicts.length ? 'pending_review' : 'adopted',
    });
    return {
      enabled: true,
      preservedHarnessPath: portable.root,
      status: await this.status(input.projectId),
    };
  }

  /**
   * When a configured harness already exists on disk, adopt it without asking the
   * user to confirm. Skips projects where sharing was explicitly declined.
   */
  async ensureSharingFromDisk(projectId: string) {
    const portable = await this.location.resolvePortable(projectId).catch(() => null);
    const status = await this.status(projectId);

    if (portable?.project.harnessSharingEnabled) {
      return {
        adopted: false,
        enabled: true,
        preservedHarnessPath: null,
        status,
      };
    }
    if (portable?.project.harnessAdoptionStatus === 'declined') {
      return {
        adopted: false,
        enabled: false,
        preservedHarnessPath: null,
        status,
      };
    }
    if (!portable || portable.migrationState === 'not-required') {
      return {
        adopted: false,
        enabled: false,
        preservedHarnessPath: null,
        status,
      };
    }

    const result = await this.setSharing({ projectId, enabled: true });
    return { adopted: true, ...result };
  }

  /**
   * Link (and optionally clone) a dedicated external harness repository for a
   * project. Passing `repositoryPath: null` clears the link and reverts to the
   * embedded `.agents` layout. Uniqueness (1:1) is enforced by the project update
   * policy.
   */
  async setHarnessRepository(input: { projectId: string; repositoryPath: string | null; cloneUrl?: string }) {
    // Capture the harness location in effect *before* the switch so the caller
    // can warn about content that will be left behind on disk (I1).
    const previous = await this.location.resolvePortable(input.projectId).catch(() => null);
    const previousRoot = previous?.root ?? null;
    if (previous?.project.harnessAdoptionStatus === 'initializing')
      throw new ConflictException('Aguarde a ativação do Harness antes de alterar sua localização.');
    if (previous?.project.harnessSharingEnabled) {
      throw new ConflictException('Desative o compartilhamento do Harness antes de alterar sua localização. Os arquivos existentes serão preservados.');
    }

    let targetPath = input.repositoryPath?.trim() || null;

    if (input.cloneUrl?.trim()) {
      if (!targetPath) throw new BadRequestException('Informe o caminho de destino para clonar o repositório de harness.');
      const destination = resolve(targetPath);
      const alreadyGit = await access(join(destination, '.git'))
        .then(() => true)
        .catch(() => false);
      if (alreadyGit) throw new ConflictException('O caminho de destino já é um repositório Git. Escolha uma pasta vazia para clonar.');
      await mkdir(destination, { recursive: true });
      await cloneGitRepository(input.cloneUrl.trim(), destination);
      targetPath = destination;
    }

    const updated = await this.updateProject.execute({
      id: input.projectId,
      harnessRepositoryPath: targetPath,
    });

    // Determine whether a harness remains behind at the old location, now
    // detached from this project (I1: orphaned harness on disk).
    const newRoot = (await this.location.resolvePortable(input.projectId).catch(() => null))?.root ?? null;
    const orphanedHarnessPath =
      previousRoot &&
      previousRoot !== newRoot &&
      (await lstat(join(previousRoot, 'lilka.json'))
        .then(() => true)
        .catch(() => false))
        ? previousRoot
        : null;

    return {
      harnessRepositoryPath: updated.harnessRepositoryPath ?? null,
      orphanedHarnessPath,
      status: await this.status(input.projectId),
    };
  }

  /**
   * Ensure the harness root has an owning Git repository.
   *
   * - Dedicated external repositories: initialise a repository at the harness
   *   root when the folder is not already a Git repository.
   * - Embedded `.agents` in a composite multi-repo workspace: initialise an
   *   independent control repository inside `.agents`.
   * - Embedded `.agents` in a single-repo workspace: no action; the harness is
   *   versioned by the enclosing project repository.
   */
  private async ensureGitOwnership(harnessRoot: string, mode: HarnessRepositoryMode): Promise<void> {
    if (mode === 'dedicated') {
      const alreadyGit = await access(join(harnessRoot, '.git'))
        .then(() => true)
        .catch(() => false);
      if (!alreadyGit) {
        await harnessGit(harnessRoot, ['init', '-b', 'main']);
      }
      return;
    }
    // Embedded harness: only take Git ownership for composite multi-repo workspaces.
    const projectRoot = join(harnessRoot, '..');
    if (isHomeProjectPath(projectRoot)) return;
    const inspection = await inspectGitWorkspace(projectRoot, { fresh: true });
    if (inspection.kind !== GitWorkspaceKind.RepositoryContainer || inspection.workspaceControlRepository) return;
    await harnessGit(harnessRoot, ['init', '-b', 'main']);
    await invalidateGitRepositoryDiscoveryCache(projectRoot);
  }

  private async assertSharingEnabled(projectId: string): Promise<void> {
    const project = await this.projects.findById(projectId);
    if (!project?.harnessSharingEnabled) throw new ConflictException('Ative explicitamente o compartilhamento do Harness antes desta ação.');
  }

  private unconfiguredStatus(projectId: string) {
    return {
      state: 'unconfigured' as const,
      configured: false,
      repositoryMode: 'none' as const,
      harnessMode: null,
      harnessPath: '',
      repositoryPath: null,
      changedPaths: [],
      error: null,
      sharingEnabled: false,
      provenanceMismatch: false,
      reconciliation: null,
      portable: undefined,
      projectId,
    };
  }

  private isPortableInspectionError(error: unknown): boolean {
    if (error instanceof ZodError || error instanceof SyntaxError || error instanceof BadRequestException || error instanceof NotFoundException) return true;
    if (error instanceof Error && ['ENOENT', 'EACCES', 'EPERM', 'ENOTDIR', 'ELOOP'].includes((error as NodeJS.ErrnoException).code ?? '')) return true;
    return (
      error instanceof Error &&
      /^(?:Automatic \.agents sharing |Symlink escapes portable root:|Cyclic or duplicate symlink path:|Unsafe portable |The portable root |Portable |Agency |Duplicate portable resource |Conflicting cognitive decision requirement:|Interrupted Skill publication |Ambiguous interrupted Skill publication)/.test(
        error.message,
      )
    );
  }
}

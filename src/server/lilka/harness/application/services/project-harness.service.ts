import { access, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ZodError } from 'zod';
import { HarnessLocationResolver, HarnessRepositoryMode } from '@/server/lilka/harness/application/services/harness-location-resolver.service';
import { HarnessProjectionRefreshService } from '@/server/lilka/harness/application/services/harness-projection-refresh.service';
import { HarnessGitStatusService } from '@/server/lilka/harness/domain/services/harness-git-status.service';
import { harnessGit } from '@/server/lilka/harness/domain/services/harness-native-filesystem';
import { PortableDatabaseHistoryImporter } from '@/server/lilka/harness/history/portable-database-history-importer.service';
import { PortableDatabaseHistoryProjector } from '@/server/lilka/harness/history/portable-database-history-projector.service';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { portableRootIsReady } from '@/server/lilka/harness/portable/portable-root.helpers';
import { type PortableSyncState, PortableSyncStateService } from '@/server/lilka/harness/portable/portable-sync-state.service';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { cloneGlobalHooksDirectory } from '@/server/lilka/hooks/application/services/dotagents-hook-loader.service';
import { KnowledgePortableService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-portable.service';
import { DotAgentsFileMutex } from '@/server/lilka/memories/domain/services/dotagents-file-mutex';
import type { ProjectHarnessAdoptionContract } from '@/server/lilka/projects/domain/contracts/project-harness-adoption.contract';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { UpdateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/update-project.use-case';
import { cloneGlobalToolsDirectory } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { hasDotAgentsProjectRoot } from '@/server/shared/dotagents/dotagents-project-config.schema';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { cloneGitRepository } from '@/server/shared/helpers/git-origin-url.helper';
import { GitWorkspaceKind, inspectGitWorkspace, invalidateGitRepositoryDiscoveryCache, isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import { type HarnessEventV1, HarnessEventV1Schema } from '@/server/shared/schemas/harness-git.schema';
import { ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

@Injectable()
export class ProjectHarnessService implements ProjectHarnessAdoptionContract {
  private readonly fallbackMutex = new DotAgentsFileMutex();

  constructor(
    private readonly updateProject: UpdateProjectUseCase,
    private readonly snapshots: BuildProjectSnapshotUseCase,
    private readonly location: HarnessLocationResolver,
    private readonly gitStatus: HarnessGitStatusService,
    private readonly projects: ProjectRepository,
    @Optional() private readonly portableHistoryImport?: PortableDatabaseHistoryImporter,
    @Optional() private readonly portableHistoryProjection?: PortableDatabaseHistoryProjector,
    @Optional() private readonly portableConfiguration?: PortableConfigurationProjectionService,
    @Optional() private readonly portableConfigurationImport?: PortableConfigurationImportService,
    @Optional() private readonly applySnapshot?: ApplyProjectSnapshotUseCase,
    @Optional() private readonly portableSyncState?: PortableSyncStateService,
    @Optional() @Inject(KnowledgePortableService) private readonly knowledgePortable?: KnowledgePortableService,
    @Optional() private readonly portableFilesystem?: PortableFilesystem,
    @Optional() private readonly fileMutex?: DotAgentsFileMutex,
    @Optional() private readonly projectionRefresh?: HarnessProjectionRefreshService,
  ) {}

  private readonly initializingProjects = new Set<string>();

  private runExclusive<T>(root: string, operation: () => Promise<T>): Promise<T> {
    return (this.fileMutex ?? this.fallbackMutex).runExclusive(resolve(root), operation);
  }

  async initialize(projectId: string) {
    const portable = await this.location.resolvePortable(projectId);
    return this.runExclusive(portable.root, () =>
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
      if (!this.portableConfiguration || !this.portableHistoryProjection) throw new ConflictException('Portable Harness services are unavailable');
      const snapshot = ProjectSnapshotSchema.parse(await buildSnapshot());
      const project = portable.project;
      if (project.harnessAdoptionStatus === 'initializing') throw new ConflictException('A ativação anterior do Harness precisa ser recuperada no reinício.');
      const previousStatus = project.harnessAdoptionStatus;
      await this.projects.update(projectId, {
        harnessAdoptionStatus: 'initializing',
        harnessSharingEnabled: false,
      });
      try {
        await mkdir(portable.root, { recursive: true });
        await this.portableConfiguration.project(portable.root, snapshot);
        await cloneGlobalToolsDirectory(resolveDotAgentsUserRoot(), portable.root, { overwriteExisting: false }).catch(() => undefined);
        await cloneGlobalHooksDirectory(resolveDotAgentsUserRoot(), portable.root, { overwriteExisting: false }).catch(() => undefined);
        const history = await this.portableHistoryProjection.projectProject(portable.root, projectId);
        await this.ensureGitOwnership(portable.root, portable.mode === 'workspace' ? 'project' : 'dedicated');
        this.portableSyncState?.recordSynced(projectId);
        await this.projectionRefresh?.recordProjectedRoot(projectId, portable.root);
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
    const counts: Record<string, number> = {};
    let sync: PortableSyncState | undefined;
    try {
      const diskResources = (await this.portableConfigurationImport?.inspect(portable.root)) ?? [];
      for (const resource of diskResources) counts[resource.kind] = (counts[resource.kind] ?? 0) + 1;
      sync = await this.portableSyncState?.inspect(portable.project, Boolean(portable.project.harnessSharingEnabled));
    } catch (error) {
      if (!this.isPortableInspectionError(error)) throw error;
      sync = {
        enabled: Boolean(portable.project.harnessSharingEnabled),
        mode: portable.mode,
        root: portable.root,
        migrationState: 'incomplete',
        lastReconciledAt: null,
        pendingLocalChanges: 0,
        pendingFilesystemChanges: 0,
        conflicts: 1,
        error: error instanceof Error ? error.message : String(error),
      };
    }
    return {
      ...status,
      ...(sync?.error ? { state: 'incompatible' as const, error: sync.error } : {}),
      configured: true,
      sharingEnabled: Boolean(portable.project.harnessSharingEnabled),
      harnessMode: portable.mode === 'workspace' ? ('project' as const) : ('dedicated' as const),
      harnessPath: portable.root,
      provenanceMismatch: false,
      originReview: null,
      manifestVersion: 1,
      resourceCounts: counts,
      reconciliation: sync
        ? {
            created: [],
            updated: [],
            archived: [],
            conflicts: [],
            pendingReview: [],
            rejected: [],
            pendingLocalChanges: sync.pendingLocalChanges,
            pendingFilesystemChanges: sync.pendingFilesystemChanges,
          }
        : null,
      portable: {
        migrationState: portable.migrationState,
        root: portable.root,
        sync,
      },
    };
  }

  /**
   * File-first reload: reads `.agents/` (the sole source of truth) and hydrates
   * the local SQLite index directly without 3-way reconciliation or conflicts.
   */
  async reconcile(projectId: string, acpBindings?: Record<string, string>) {
    await this.assertSharingEnabled(projectId);
    const portable = await this.location.resolvePortable(projectId).catch(() => null);
    if (!portable || !portableRootIsReady(portable.migrationState)) throw new ConflictException('Initialize the project Harness before reconciling');
    if (!this.portableHistoryImport || !this.portableConfigurationImport) throw new ConflictException('Portable services are unavailable');
    return this.runExclusive(portable.root, async () => {
      await this.knowledgePortable?.sync(projectId, portable.root);
      const baseSnapshot = await this.snapshots.execute(projectId, {
        includePortableKnowledge: true,
        automaticSharing: true,
      });
      const hydrated = await this.portableConfigurationImport!.buildSnapshotFromDisk(portable.root, baseSnapshot);
      if (!this.applySnapshot) throw new ConflictException('Portable configuration importer is unavailable');
      await this.applySnapshot.execute(projectId, hydrated.snapshot, {
        reviewedHarness: false,
        acpBindings,
        portableDeletions: hydrated.removedResources,
      });
      const imported = await this.portableHistoryImport!.importProject(portable.root, projectId);
      this.portableSyncState?.recordSynced(projectId);
      await this.projectionRefresh?.recordProjectedRoot(projectId, portable.root);
      return {
        created: [],
        updated: [`conversations:${imported.conversations}`, `tasks:${imported.tasks}`, `records:${imported.records}`],
        archived: [],
        conflicts: [],
        pendingReview: [],
        rejected: [],
      };
    });
  }

  private portableEventPath(event: HarnessEventV1): string {
    const id = event.entityRef.includes(':') ? event.entityRef.slice(event.entityRef.indexOf(':') + 1) : event.entityRef;
    if (event.type === 'conversation') return `conversations/${id}.md`;
    if (event.type === 'task' || event.type === 'task-comment' || event.type === 'trace') return `lines/${id}/tasks`;
    return `${event.type}:${event.id}`;
  }

  async setSharing(input: { projectId: string; enabled: boolean }) {
    const portable = await this.location.resolvePortable(input.projectId);
    if (!input.enabled) {
      const configured = await hasDotAgentsProjectRoot(portable.root);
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
    const previousStatus = portable.project.harnessAdoptionStatus;
    const previousSharing = portable.project.harnessSharingEnabled;
    await this.projects.update(input.projectId, {
      harnessSharingEnabled: true,
      harnessAdoptionStatus: 'pending_review',
    });
    try {
      await this.reconcile(input.projectId);
    } catch (error) {
      await this.projects.update(input.projectId, {
        harnessSharingEnabled: previousSharing && previousStatus === 'adopted',
        harnessAdoptionStatus: previousStatus,
      });
      throw error;
    }
    await this.projects.update(input.projectId, {
      harnessSharingEnabled: true,
      harnessAdoptionStatus: 'adopted',
    });
    return {
      enabled: true,
      preservedHarnessPath: portable.root,
      status: await this.status(input.projectId),
    };
  }

  async ensureSharingFromDisk(projectId: string) {
    const portable = await this.location.resolvePortable(projectId).catch(() => null);
    const status = await this.status(projectId);

    if (!portable) {
      return {
        adopted: false,
        enabled: false,
        preservedHarnessPath: null,
        status,
      };
    }

    if (portable.project.harnessSharingEnabled && portable.project.harnessAdoptionStatus === 'adopted') {
      await cloneGlobalToolsDirectory(resolveDotAgentsUserRoot(), portable.root, { overwriteExisting: false }).catch(() => undefined);
      return {
        adopted: false,
        enabled: true,
        preservedHarnessPath: null,
        status,
      };
    }

    const result = await this.setSharing({ projectId, enabled: true });
    return { adopted: true, ...result };
  }

  async setHarnessRepository(input: { projectId: string; repositoryPath: string | null; cloneUrl?: string }) {
    const previous = await this.location.resolvePortable(input.projectId).catch(() => null);
    const previousRoot = previous?.root ?? null;
    if (previous?.project.harnessAdoptionStatus === 'initializing')
      throw new ConflictException('Aguarde a ativação do Harness antes de alterar sua localização.');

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

    const newPortable = await this.location.resolvePortable(input.projectId).catch(() => null);
    const newRoot = newPortable?.root ?? null;
    const orphanedHarnessPath = previousRoot && previousRoot !== newRoot && (await hasDotAgentsProjectRoot(previousRoot)) ? previousRoot : null;

    // Keep .agents synchronization continuously active after switching the control folder.
    if (newRoot && newRoot !== previousRoot) {
      await this.setSharing({
        projectId: input.projectId,
        enabled: true,
      }).catch(() => undefined);
    }

    return {
      harnessRepositoryPath: updated.harnessRepositoryPath ?? null,
      orphanedHarnessPath,
      status: await this.status(input.projectId),
    };
  }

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
      /^(?:Automatic \.agents sharing |Symlink escapes portable root:|Cyclic or duplicate symlink path:|Unsafe portable |The portable root |Portable |Agency |Duplicate portable resource )/.test(
        error.message,
      )
    );
  }
}

import { access, lstat, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { BadRequestException, ConflictException, Injectable, Optional } from '@nestjs/common';
import { HarnessLocationResolver, type HarnessRepositoryMode } from '@/server/lilka/harness/application/services/harness-location-resolver.service';
import { HarnessReconciliationService } from '@/server/lilka/harness/application/services/harness-reconciliation.service';
import { HarnessEventJournal } from '@/server/lilka/harness/domain/services/harness-event-journal.service';
import { HarnessFilesystemStore } from '@/server/lilka/harness/domain/services/harness-filesystem.store';
import { HarnessGitStatusService } from '@/server/lilka/harness/domain/services/harness-git-status.service';
import { HarnessMigrationService } from '@/server/lilka/harness/domain/services/harness-migration.service';
import { harnessGit } from '@/server/lilka/harness/domain/services/harness-native-filesystem';
import { PortableDatabaseHistoryImporter } from '@/server/lilka/harness/history/portable-database-history-importer.service';
import { PortableDatabaseHistoryProjector } from '@/server/lilka/harness/history/portable-database-history-projector.service';
import { PortableManifestStore } from '@/server/lilka/harness/portable/portable-manifest.store';
import { PortableMigrationService } from '@/server/lilka/harness/portable/portable-migration.service';
import { PortableSyncStateService } from '@/server/lilka/harness/portable/portable-sync-state.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { PortableConfigurationReconciliationService } from '@/server/lilka/harness/portable-resources/portable-configuration-reconciliation.service';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { UpdateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/update-project.use-case';
import { cloneGitRepository } from '@/server/shared/helpers/git-origin-url.helper';
import { GitWorkspaceKind, inspectGitWorkspace, invalidateGitRepositoryDiscoveryCache, isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import { type HarnessEventV1, HarnessEventV1Schema } from '@/server/shared/schemas/harness-git.schema';
import { ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

@Injectable()
export class ProjectHarnessService {
  constructor(
    private readonly updateProject: UpdateProjectUseCase,
    private readonly snapshots: BuildProjectSnapshotUseCase,
    private readonly filesystem: HarnessFilesystemStore,
    private readonly location: HarnessLocationResolver,
    readonly _legacyMigration: HarnessMigrationService,
    private readonly journal: HarnessEventJournal,
    private readonly gitStatus: HarnessGitStatusService,
    private readonly reconciliation: HarnessReconciliationService,
    private readonly projects: ProjectRepository,
    @Optional() private readonly portableHistoryImport?: PortableDatabaseHistoryImporter,
    @Optional() private readonly portableHistoryProjection?: PortableDatabaseHistoryProjector,
    @Optional() private readonly portableConfiguration?: PortableConfigurationProjectionService,
    @Optional() private readonly portableManifests?: PortableManifestStore,
    @Optional() private readonly portableMigration?: PortableMigrationService,
    @Optional() private readonly portableConfigurationReconciliation?: PortableConfigurationReconciliationService,
    @Optional() private readonly applySnapshot?: ApplyProjectSnapshotUseCase,
    @Optional() private readonly portableSyncState?: PortableSyncStateService,
  ) {}

  private readonly initializingProjects = new Set<string>();

  async initialize(projectId: string) {
    return this.initializeSnapshot(projectId, () => this.snapshots.execute(projectId));
  }

  async migrate(projectId: string, snapshot: unknown) {
    return this.initializeSnapshot(projectId, async () => snapshot);
  }

  async previewPortableMigration(projectId: string) {
    if (!this.portableMigration) throw new ConflictException('Portable migration service is unavailable');
    const portable = await this.location.resolvePortable(projectId);
    if (portable.migrationState === 'migrated') throw new ConflictException('The project portable root is already configured');
    const legacy = await this.portableMigration.previewLegacy(portable);
    if (!this.portableConfigurationReconciliation) return legacy;
    const generated = await this.portableConfigurationReconciliation.previewSnapshot(ProjectSnapshotSchema.parse(await this.snapshots.execute(projectId)));
    const generatedConflicts: string[] = [];
    for (const item of generated) {
      const exists = await lstat(join(portable.root, item.path))
        .then(() => true)
        .catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return false;
          throw error;
        });
      if (exists) generatedConflicts.push(`destination exists: ${item.path}`);
    }
    return {
      ...legacy,
      mappings: [
        ...legacy.mappings,
        ...generated.map((item) => ({
          source: `database:${item.kind}:${item.id}`,
          destination: item.path,
          reason: 'generated from the validated transactional project state',
        })),
      ],
      files: legacy.files + generated.length,
      bytes: legacy.bytes + generated.reduce((total, item) => total + item.bytes, 0),
      conflicts: [...legacy.conflicts, ...generatedConflicts],
      canMigrate: legacy.canMigrate && generatedConflicts.length === 0,
    };
  }

  async executePortableMigration(projectId: string) {
    if (!this.portableMigration || !this.portableManifests || !this.portableConfiguration || !this.portableHistoryProjection)
      throw new ConflictException('Portable migration services are unavailable');
    if (this.initializingProjects.has(projectId)) throw new ConflictException('A migração do Harness já está em andamento.');
    const portable = await this.location.resolvePortable(projectId);
    if (portable.migrationState === 'migrated') throw new ConflictException('The project portable root is already configured');
    this.initializingProjects.add(projectId);
    const previousStatus = portable.project.harnessAdoptionStatus;
    await this.projects.update(projectId, { harnessAdoptionStatus: 'initializing', harnessSharingEnabled: false });
    try {
      const snapshot = ProjectSnapshotSchema.parse(await this.snapshots.execute(projectId));
      const resumedManifest = portable.migrationState === 'incomplete' ? await this.portableManifests.read(portable.root) : null;
      const completePreview = resumedManifest ? null : await this.previewPortableMigration(projectId);
      if (completePreview && !completePreview.canMigrate)
        throw new ConflictException(`Portable migration cannot continue: ${[...completePreview.conflicts, ...completePreview.unsafe].join('; ')}`);
      const preview = resumedManifest ? null : await this.portableMigration.previewLegacy(portable);
      if (preview && !preview.canMigrate)
        throw new ConflictException(`Portable migration cannot continue: ${[...preview.conflicts, ...preview.unsafe].join('; ')}`);
      const migrated = preview ? await this.portableMigration.execute(preview) : null;
      const migratedAt = resumedManifest?.migration.migratedAt ?? new Date().toISOString();
      const backupPath = resumedManifest?.migration.backupPath ?? migrated?.backupPath ?? null;
      await this.portableManifests.write(portable.root, {
        ...(resumedManifest ?? {
          schemaVersion: 1 as const,
          resources: [],
          aliases: {},
          tombstones: [],
          extensions: {},
          checkpoint: { reconciledAt: null, revision: 0 },
        }),
        project: { id: projectId, name: portable.project.name },
        migration: {
          ...(resumedManifest?.migration ?? {}),
          source: portable.mode === 'workspace' ? 'embedded' : 'dedicated',
          sourceVersion: 4,
          migratedAt,
          backupPath,
          incomplete: true,
        },
        checkpoint: resumedManifest?.checkpoint ?? { reconciledAt: null, revision: 0 },
      });
      await this.portableConfiguration.project(portable.root, snapshot);
      const history = await this.portableHistoryProjection.projectProject(portable.root, projectId);
      const projected = this.portableConfigurationReconciliation
        ? await this.portableConfigurationReconciliation.reconcile(portable.root, snapshot, await this.portableManifests.read(portable.root))
        : null;
      await this.portableManifests.write(
        portable.root,
        projected
          ? { ...projected.manifest, migration: { ...projected.manifest.migration, incomplete: false } }
          : {
              schemaVersion: 1,
              project: { id: projectId, name: portable.project.name },
              resources: [],
              aliases: {},
              migration: { source: portable.mode === 'workspace' ? 'embedded' : 'dedicated', sourceVersion: 4, migratedAt, backupPath, incomplete: false },
              checkpoint: { reconciledAt: migratedAt, revision: 1 },
              tombstones: [],
              extensions: {},
            },
      );
      await this.ensureGitOwnership(portable.root, portable.mode === 'workspace' ? 'project' : 'dedicated');
      await this.projects.update(projectId, { harnessAdoptionStatus: 'adopted', harnessSharingEnabled: true });
      return { projectId, projectRef: projectId, events: history.records, status: await this.status(projectId) };
    } catch (error) {
      await this.projects.update(projectId, { harnessAdoptionStatus: previousStatus, harnessSharingEnabled: false });
      throw error;
    } finally {
      this.initializingProjects.delete(projectId);
    }
  }

  private async initializeSnapshot(projectId: string, buildSnapshot: () => Promise<unknown>) {
    if (this.initializingProjects.has(projectId)) throw new ConflictException('A ativação do Harness já está em andamento.');
    this.initializingProjects.add(projectId);
    try {
      if (typeof this.location.resolvePortable !== 'function') return await this.initializeLegacyTestDouble(projectId, buildSnapshot);
      const portable = await this.location.resolvePortable(projectId);
      if (portable.migrationState === 'migrated') throw new ConflictException('The project portable root is already configured');
      if (portable.migrationState === 'required' || (portable.migrationState === 'incomplete' && portable.legacyRoot))
        throw new ConflictException('A legacy Harness requires an explicit migration preview before synchronization can be enabled.');
      if (!this.portableManifests || !this.portableConfiguration || !this.portableHistoryProjection)
        throw new ConflictException('Portable Harness services are unavailable');
      const snapshot = ProjectSnapshotSchema.parse(await buildSnapshot());
      const project = portable.project;
      if (project.harnessAdoptionStatus === 'initializing') throw new ConflictException('A ativação anterior do Harness precisa ser recuperada no reinício.');
      const previousStatus = project.harnessAdoptionStatus;
      await this.projects.update(projectId, { harnessAdoptionStatus: 'initializing', harnessSharingEnabled: false });
      try {
        const interrupted = portable.migrationState === 'incomplete' ? await this.portableManifests.read(portable.root) : null;
        await this.portableManifests.write(portable.root, {
          ...(interrupted ?? { schemaVersion: 1 as const, resources: [], aliases: {}, tombstones: [], extensions: {} }),
          project: { id: projectId, name: project.name },
          migration: { source: null, sourceVersion: null, migratedAt: null, backupPath: null, incomplete: true },
          checkpoint: interrupted?.checkpoint ?? { reconciledAt: null, revision: 0 },
        });
        await this.portableConfiguration.project(portable.root, snapshot);
        const history = await this.portableHistoryProjection.projectProject(portable.root, projectId);
        if (this.portableConfigurationReconciliation) {
          const indexed = await this.portableConfigurationReconciliation.reconcile(portable.root, snapshot, await this.portableManifests.read(portable.root));
          await this.portableManifests.write(portable.root, { ...indexed.manifest, migration: { ...indexed.manifest.migration, incomplete: false } });
        }
        await this.ensureGitOwnership(portable.root, portable.mode === 'workspace' ? 'project' : 'dedicated');
        await this.projects.update(projectId, { harnessAdoptionStatus: 'adopted', harnessSharingEnabled: true });
        return { projectId, projectRef: projectId, events: history.records, status: await this.status(projectId) };
      } catch (error) {
        await this.projects.update(projectId, { harnessAdoptionStatus: previousStatus, harnessSharingEnabled: false });
        throw error;
      }
    } finally {
      this.initializingProjects.delete(projectId);
    }
  }

  /** Compatibility seam for isolated pre-portable test doubles; production resolvers always expose resolvePortable. */
  private async initializeLegacyTestDouble(projectId: string, buildSnapshot: () => Promise<unknown>) {
    const { harnessRoot, mode, project } = await this.location.resolve(projectId);
    if (project.harnessAdoptionStatus === 'initializing') throw new ConflictException('A ativação anterior do Harness precisa ser recuperada no reinício.');
    if (await this.filesystem.isConfigured(harnessRoot)) throw new ConflictException('The project harness is already configured');
    const snapshot = await buildSnapshot();
    const previousStatus = project.harnessAdoptionStatus;
    await this.projects.update(projectId, { harnessAdoptionStatus: 'initializing', harnessSharingEnabled: false });
    try {
      await this.filesystem.recoverInterruptedWrites(harnessRoot);
      const migrated = await this._legacyMigration.migrateV4(harnessRoot, snapshot, projectId, {
        beforePublish: () => this.ensureGitOwnership(harnessRoot, mode),
      });
      await this.projects.update(projectId, { harnessAdoptionStatus: 'adopted', harnessSharingEnabled: true });
      return { projectId, projectRef: migrated.manifest.project.id, events: migrated.events, status: await this.status(projectId) };
    } catch (error) {
      await this.projects.update(projectId, { harnessAdoptionStatus: previousStatus, harnessSharingEnabled: false });
      throw error;
    }
  }

  async append(projectId: string, input: Omit<HarnessEventV1, 'projectRef'>) {
    await this.assertSharingEnabled(projectId);
    const portable = typeof this.location.resolvePortable === 'function' ? await this.location.resolvePortable(projectId).catch(() => null) : null;
    if (portable?.migrationState === 'migrated') {
      if (!this.portableHistoryProjection) throw new ConflictException('Portable history projection is unavailable');
      await this.portableHistoryProjection.projectProject(portable.root, projectId);
      const event = HarnessEventV1Schema.parse({ ...input, projectRef: portable.project.id });
      return { path: this.portableEventPath(event), event };
    }
    const { harnessRoot } = await this.location.resolve(projectId);
    const manifest = await this.filesystem.readManifest(harnessRoot);
    const event = HarnessEventV1Schema.parse({ ...input, projectRef: manifest.project.id });
    return { path: await this.journal.append(harnessRoot, event), event };
  }

  async status(projectId: string) {
    const portable = typeof this.location.resolvePortable === 'function' ? await this.location.resolvePortable(projectId).catch(() => null) : null;
    if (portable?.migrationState === 'migrated') {
      const status = await this.gitStatus.inspect(portable.root, portable.mode === 'workspace' ? 'project' : 'dedicated');
      const manifest = await this.portableManifests?.read(portable.root);
      const localResources = this.portableConfigurationReconciliation
        ? await this.portableConfigurationReconciliation.previewSnapshot(await this.snapshots.execute(projectId))
        : [];
      const sync = await this.portableSyncState?.inspect(portable.project, Boolean(portable.project.harnessSharingEnabled), localResources);
      const requirements = this.portableConfigurationReconciliation?.inspectDecisionRequirements
        ? await this.portableConfigurationReconciliation.inspectDecisionRequirements(portable.root)
        : [];
      const decisionBindings = requirements.length && this.applySnapshot ? await this.applySnapshot.describeDecisionBindings(projectId, requirements) : [];
      const counts: Record<string, number> = {};
      for (const resource of manifest?.resources ?? []) counts[resource.kind] = (counts[resource.kind] ?? 0) + 1;
      return {
        ...status,
        configured: true,
        sharingEnabled: Boolean(portable.project.harnessSharingEnabled),
        harnessMode: portable.mode === 'workspace' ? ('project' as const) : ('dedicated' as const),
        harnessPath: portable.root,
        provenanceMismatch: false,
        originReview: null,
        manifestVersion: manifest?.schemaVersion ?? 1,
        resourceCounts: counts,
        reconciliation:
          sync || decisionBindings.length
            ? {
                created: [],
                updated: [],
                archived: [],
                conflicts: [],
                pendingReview: [],
                rejected: [],
                ...(decisionBindings.length ? { decisionBindings } : {}),
                pendingLocalChanges: sync?.pendingLocalChanges,
                pendingFilesystemChanges: sync?.pendingFilesystemChanges,
              }
            : null,
        portable: { migrationState: portable.migrationState, root: portable.root, sync },
      };
    }
    const { harnessRoot, mode, project } = await this.location.resolve(projectId);
    const status = await this.gitStatus.inspect(harnessRoot, mode);
    // Surface the explicit opt-in flag so callers (e.g. the runtime→journal
    // checkpoint boundary) can gate journaling on sharing consent without a
    // second project lookup.
    const sharingEnabled = Boolean(project.harnessSharingEnabled);
    const portableState = portable ? { migrationState: portable.migrationState, root: portable.root } : undefined;
    if (!status.configured || status.state === 'incompatible' || status.state === 'error')
      return { ...status, sharingEnabled, provenanceMismatch: false, reconciliation: null, portable: portableState };
    const manifest = await this.filesystem.readManifest(harnessRoot);
    const originReview = await this.getOriginReview(harnessRoot, projectId);
    const provenanceMismatch = false; // Sharing consent covers the complete portable Harness.
    const reconciliation = await this.reconciliation.inspect(harnessRoot, projectId);
    return {
      ...status,
      sharingEnabled,
      provenanceMismatch,
      originReview,
      manifestVersion: manifest.schemaVersion,
      resourceCounts: Object.fromEntries(Object.entries(manifest.resources).map(([type, entries]) => [type, entries.length])),
      state: reconciliation.rejected.length ? ('incompatible' as const) : reconciliation.pendingReview.length ? ('pending-review' as const) : status.state,
      reconciliation,
      portable: portableState,
    };
  }

  /**
   * A foreign manifest requires an explicit local origin decision bound to its
   * digest and root. Executable resources retain their separate trust decisions.
   * Legacy manifests without originId keep the existing compatibility behavior.
   */
  private async getOriginReview(harnessRoot: string, projectId: string) {
    const manifest = await this.filesystem.readManifest(harnessRoot);
    if (!manifest.project.originId || manifest.project.originId === projectId) return null;
    return { ...(await this.reconciliation.reviewOrigin(harnessRoot, projectId)), trusted: true };
  }

  async reconcile(projectId: string, acpBindings?: Record<string, string>, decisionBindings?: Record<string, string>) {
    await this.assertSharingEnabled(projectId);
    const portable = typeof this.location.resolvePortable === 'function' ? await this.location.resolvePortable(projectId).catch(() => null) : null;
    if (portable?.migrationState === 'migrated') {
      if (!this.portableHistoryImport || !this.portableConfigurationReconciliation || !this.portableManifests)
        throw new ConflictException('Portable reconciliation services are unavailable');
      const snapshot = await this.snapshots.execute(projectId);
      const configuration = await this.portableConfigurationReconciliation.reconcile(portable.root, snapshot, await this.portableManifests.read(portable.root));
      if (configuration.changedSnapshot) {
        if (!this.applySnapshot) throw new ConflictException('Portable configuration importer is unavailable');
        await this.applySnapshot.execute(projectId, configuration.snapshot, { reviewedHarness: false, acpBindings, decisionBindings });
      }
      await this.portableManifests.write(portable.root, configuration.manifest);
      const dataRoot = resolve(process.env.LILKA_DATA_DIR?.trim() || join(homedir(), '.lilka'));
      const imported = await this.portableHistoryImport.importProject(portable.root, join(dataRoot, 'portable', projectId), projectId);
      return {
        created: [],
        updated: [`conversations:${imported.conversations}`, `agency-tasks:${imported.tasks}`, `journal-records:${imported.records}`],
        archived: [],
        conflicts: configuration.conflicts.map((item) => ({ path: item.identity, message: item.reason })),
        pendingReview: [],
        rejected: [],
      };
    }
    const { harnessRoot } = await this.location.resolve(projectId);
    const result = await this.reconciliation.apply(projectId, harnessRoot, acpBindings, decisionBindings);
    const adopted = result.conflicts.length === 0 && result.rejected.length === 0 && result.pendingReview.length === 0;
    await this.projects.update(projectId, { harnessAdoptionStatus: adopted ? 'adopted' : 'pending_review' });
    return result;
  }

  private portableEventPath(event: HarnessEventV1): string {
    const id = event.entityRef.includes(':') ? event.entityRef.slice(event.entityRef.indexOf(':') + 1) : event.entityRef;
    if (event.type === 'conversation') return `conversations/${id}/messages.ndjson`;
    if (event.type === 'task' || event.type === 'task-comment' || event.type === 'trace') return `agency-tasks/${id}.ndjson`;
    return `lilka.json#${event.type}:${event.id}`;
  }

  async setSharing(input: { projectId: string; enabled: boolean }) {
    const portable = typeof this.location.resolvePortable === 'function' ? await this.location.resolvePortable(input.projectId) : null;
    if (portable?.migrationState === 'migrated') {
      if (!input.enabled) {
        await this.projects.update(input.projectId, { harnessSharingEnabled: false, harnessAdoptionStatus: 'declined' });
        return { enabled: false, preservedHarnessPath: portable.root, status: await this.status(input.projectId) };
      }
      await this.projects.update(input.projectId, { harnessSharingEnabled: true, harnessAdoptionStatus: 'pending_review' });
      await this.reconcile(input.projectId);
      await this.projects.update(input.projectId, { harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' });
      return { enabled: true, preservedHarnessPath: portable.root, status: await this.status(input.projectId) };
    }
    if (portable?.migrationState === 'required' || portable?.migrationState === 'incomplete')
      throw new ConflictException('A legacy Harness requires an explicit migration preview before synchronization can be enabled.');
    const location = await this.location.resolve(input.projectId);
    if (location.project.harnessAdoptionStatus === 'initializing') throw new ConflictException('Aguarde a ativação do Harness em andamento.');
    if (!input.enabled) {
      const configured = await this.filesystem.isConfigured(location.harnessRoot);
      await this.projects.update(input.projectId, { harnessSharingEnabled: false, harnessAdoptionStatus: 'declined' });
      return {
        enabled: false,
        preservedHarnessPath: configured ? location.harnessRoot : null,
        status: await this.status(input.projectId),
      };
    }

    if (!(await this.filesystem.isConfigured(location.harnessRoot))) {
      const initialized = await this.initialize(input.projectId);
      return { enabled: true, preservedHarnessPath: null, status: initialized.status };
    }

    const status = await this.status(input.projectId);
    if (
      status.state === 'incompatible' ||
      status.state === 'error' ||
      status.provenanceMismatch ||
      status.reconciliation?.conflicts.length ||
      status.reconciliation?.rejected.length
    ) {
      await this.projects.update(input.projectId, { harnessSharingEnabled: true, harnessAdoptionStatus: 'pending_review' });
      return { enabled: true, preservedHarnessPath: null, status };
    }
    // Import existing portable content before projection can overwrite it.
    await this.projects.update(input.projectId, { harnessSharingEnabled: true, harnessAdoptionStatus: 'pending_review' });
    await this.reconcile(input.projectId);
    return { enabled: true, preservedHarnessPath: null, status: await this.status(input.projectId) };
  }

  /**
   * When a configured harness already exists on disk, adopt it without asking the
   * user to confirm. Skips projects where sharing was explicitly declined.
   */
  async ensureSharingFromDisk(projectId: string) {
    const portable = typeof this.location.resolvePortable === 'function' ? await this.location.resolvePortable(projectId) : null;
    const location = await this.location.resolve(projectId);
    const status = await this.status(projectId);

    if (location.project.harnessSharingEnabled) {
      return { adopted: false, enabled: true, preservedHarnessPath: null, status };
    }
    if (location.project.harnessAdoptionStatus === 'declined') {
      return { adopted: false, enabled: false, preservedHarnessPath: null, status };
    }
    if (portable?.migrationState === 'required' || portable?.migrationState === 'incomplete') {
      return { adopted: false, enabled: false, preservedHarnessPath: portable.legacyRoot, status };
    }
    if (!(await this.filesystem.isConfigured(location.harnessRoot))) {
      return { adopted: false, enabled: false, preservedHarnessPath: null, status };
    }

    const result = await this.setSharing({ projectId, enabled: true });
    return { adopted: true, ...result };
  }

  async decideTrust(projectId: string, input: { path: string; digest: string; decision: 'trusted' | 'rejected'; reason?: string; userId?: string }) {
    await this.assertSharingEnabled(projectId);
    const { harnessRoot } = await this.location.resolve(projectId);
    await this.reconciliation.decide(projectId, harnessRoot, input);
    return this.status(projectId);
  }

  /**
   * Link (and optionally clone) a dedicated external harness repository for a
   * project. Passing `repositoryPath: null` clears the link and reverts to the
   * embedded `.lilka` model. Uniqueness (1:1) is enforced by the project update
   * policy.
   */
  async setHarnessRepository(input: { projectId: string; repositoryPath: string | null; cloneUrl?: string }) {
    // Capture the harness location in effect *before* the switch so the caller
    // can warn about content that will be left behind on disk (I1).
    const previous = await this.location
      .resolve(input.projectId)
      .then((location) => location)
      .catch(() => null);
    const previousRoot = previous?.harnessRoot ?? null;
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

    const updated = await this.updateProject.execute({ id: input.projectId, harnessRepositoryPath: targetPath });

    // Determine whether a harness remains behind at the old location, now
    // detached from this project (I1: orphaned harness on disk).
    const newRoot = (await this.location.resolve(input.projectId).catch(() => null))?.harnessRoot ?? null;
    const orphanedHarnessPath =
      previousRoot && previousRoot !== newRoot && (await this.filesystem.isConfigured(previousRoot).catch(() => false)) ? previousRoot : null;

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
   * - Embedded `.lilka` in a composite multi-repo workspace: initialise an
   *   independent control repository inside `.lilka`.
   * - Embedded `.lilka` in a single-repo workspace: no action; the harness is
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
}

import { access, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { HarnessLocationResolver, type HarnessRepositoryMode } from '@/server/lilka/harness/application/services/harness-location-resolver.service';
import { HarnessReconciliationService } from '@/server/lilka/harness/application/services/harness-reconciliation.service';
import { HarnessEventJournal } from '@/server/lilka/harness/domain/services/harness-event-journal.service';
import { HarnessFilesystemStore } from '@/server/lilka/harness/domain/services/harness-filesystem.store';
import { HarnessGitStatusService } from '@/server/lilka/harness/domain/services/harness-git-status.service';
import { HarnessMigrationService } from '@/server/lilka/harness/domain/services/harness-migration.service';
import { harnessGit } from '@/server/lilka/harness/domain/services/harness-native-filesystem';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { UpdateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/update-project.use-case';
import { cloneGitRepository } from '@/server/shared/helpers/git-origin-url.helper';
import { GitWorkspaceKind, inspectGitWorkspace, invalidateGitRepositoryDiscoveryCache, isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import { type HarnessEventV1, HarnessEventV1Schema } from '@/server/shared/schemas/harness-git.schema';

@Injectable()
export class ProjectHarnessService {
  constructor(
    private readonly updateProject: UpdateProjectUseCase,
    private readonly snapshots: BuildProjectSnapshotUseCase,
    private readonly filesystem: HarnessFilesystemStore,
    private readonly location: HarnessLocationResolver,
    private readonly migration: HarnessMigrationService,
    private readonly journal: HarnessEventJournal,
    private readonly gitStatus: HarnessGitStatusService,
    private readonly reconciliation: HarnessReconciliationService,
    private readonly projects: ProjectRepository,
  ) {}

  private readonly initializingProjects = new Set<string>();

  async initialize(projectId: string) {
    return this.initializeSnapshot(projectId, () => this.snapshots.execute(projectId));
  }

  async migrate(projectId: string, snapshot: unknown) {
    return this.initializeSnapshot(projectId, async () => snapshot);
  }

  private async initializeSnapshot(projectId: string, buildSnapshot: () => Promise<unknown>) {
    if (this.initializingProjects.has(projectId)) throw new ConflictException('A ativação do Harness já está em andamento.');
    this.initializingProjects.add(projectId);
    try {
      const { harnessRoot, mode, project } = await this.location.resolve(projectId);
      if (project.harnessAdoptionStatus === 'initializing') throw new ConflictException('A ativação anterior do Harness precisa ser recuperada no reinício.');
      if (await this.filesystem.isConfigured(harnessRoot)) throw new ConflictException('The project harness is already configured');
      const snapshot = await buildSnapshot();
      const previousStatus = project.harnessAdoptionStatus;
      await this.projects.update(projectId, { harnessAdoptionStatus: 'initializing', harnessSharingEnabled: false });
      try {
        await this.filesystem.recoverInterruptedWrites(harnessRoot);
        const migrated = await this.migration.migrateV4(harnessRoot, snapshot, projectId, { beforePublish: () => this.ensureGitOwnership(harnessRoot, mode) });
        await this.projects.update(projectId, { harnessAdoptionStatus: 'adopted', harnessSharingEnabled: true });
        return { projectId, projectRef: migrated.manifest.project.id, events: migrated.events, status: await this.status(projectId) };
      } catch (error) {
        await this.projects.update(projectId, { harnessAdoptionStatus: previousStatus, harnessSharingEnabled: false });
        throw error;
      }
    } finally {
      this.initializingProjects.delete(projectId);
    }
  }

  async append(projectId: string, input: Omit<HarnessEventV1, 'projectRef'>) {
    await this.assertSharingEnabled(projectId);
    const { harnessRoot } = await this.location.resolve(projectId);
    const manifest = await this.filesystem.readManifest(harnessRoot);
    const event = HarnessEventV1Schema.parse({ ...input, projectRef: manifest.project.id });
    return { path: await this.journal.append(harnessRoot, event), event };
  }

  async status(projectId: string) {
    const { harnessRoot, mode, project } = await this.location.resolve(projectId);
    const status = await this.gitStatus.inspect(harnessRoot, mode);
    // Surface the explicit opt-in flag so callers (e.g. the runtime→journal
    // checkpoint boundary) can gate journaling on sharing consent without a
    // second project lookup.
    const sharingEnabled = Boolean(project.harnessSharingEnabled);
    if (!status.configured || status.state === 'incompatible' || status.state === 'error')
      return { ...status, sharingEnabled, provenanceMismatch: false, reconciliation: null };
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

  async reconcile(projectId: string, acpBindings?: Record<string, string>) {
    await this.assertSharingEnabled(projectId);
    const { harnessRoot } = await this.location.resolve(projectId);
    const result = await this.reconciliation.apply(projectId, harnessRoot, acpBindings);
    const adopted = result.conflicts.length === 0 && result.rejected.length === 0 && result.pendingReview.length === 0;
    await this.projects.update(projectId, { harnessAdoptionStatus: adopted ? 'adopted' : 'pending_review' });
    return result;
  }

  async setSharing(input: { projectId: string; enabled: boolean }) {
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
    const location = await this.location.resolve(projectId);
    const status = await this.status(projectId);

    if (location.project.harnessSharingEnabled) {
      return { adopted: false, enabled: true, preservedHarnessPath: null, status };
    }
    if (location.project.harnessAdoptionStatus === 'declined') {
      return { adopted: false, enabled: false, preservedHarnessPath: null, status };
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

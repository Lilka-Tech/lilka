import { execFile } from 'node:child_process';
import { access, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { UpdateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/update-project.use-case';
import { cloneGitRepository } from '@/server/shared/helpers/git-origin-url.helper';
import { GitWorkspaceKind, inspectGitWorkspace, invalidateGitRepositoryDiscoveryCache } from '@/server/shared/helpers/git-workspace.helper';
import { type HarnessEventV1, HarnessEventV1Schema } from '@/server/shared/schemas/harness-git.schema';
import { HarnessEventJournal } from './harness-event-journal.service';
import { HarnessFilesystemStore } from './harness-filesystem.store';
import { HarnessGitStatusService } from './harness-git-status.service';
import { HarnessLocationResolver, type HarnessRepositoryMode } from './harness-location-resolver.service';
import { HarnessMigrationService } from './harness-migration.service';
import { HarnessReconciliationService } from './harness-reconciliation.service';

const execFileAsync = promisify(execFile);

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
  ) {}

  async initialize(projectId: string) {
    const { harnessRoot, mode } = await this.location.resolve(projectId);
    if (await this.filesystem.isConfigured(harnessRoot)) throw new ConflictException('The project harness is already configured');
    const snapshot = await this.snapshots.execute(projectId);
    const migrated = await this.migration.migrateV4(harnessRoot, snapshot, projectId);
    await this.ensureGitOwnership(harnessRoot, mode);
    return { projectId, projectRef: migrated.manifest.project.id, events: migrated.events, status: await this.status(projectId) };
  }

  async migrate(projectId: string, snapshot: unknown) {
    const { harnessRoot, mode } = await this.location.resolve(projectId);
    if (await this.filesystem.isConfigured(harnessRoot)) throw new ConflictException('The project harness is already configured');
    const migrated = await this.migration.migrateV4(harnessRoot, snapshot, projectId);
    await this.ensureGitOwnership(harnessRoot, mode);
    return { projectId, projectRef: migrated.manifest.project.id, events: migrated.events, status: await this.status(projectId) };
  }

  async append(projectId: string, input: Omit<HarnessEventV1, 'projectRef'>) {
    const { harnessRoot } = await this.location.resolve(projectId);
    const manifest = await this.filesystem.readManifest(harnessRoot);
    const event = HarnessEventV1Schema.parse({ ...input, projectRef: manifest.project.id });
    return { path: await this.journal.append(harnessRoot, event), event };
  }

  async status(projectId: string) {
    const { harnessRoot, mode } = await this.location.resolve(projectId);
    const status = await this.gitStatus.inspect(harnessRoot, mode);
    if (!status.configured || status.state === 'incompatible') return { ...status, provenanceMismatch: false, reconciliation: null };
    const provenanceMismatch = await this.hasProvenanceMismatch(harnessRoot, projectId);
    const reconciliation = await this.reconciliation.inspect(harnessRoot, projectId);
    return {
      ...status,
      provenanceMismatch,
      state: reconciliation.rejected.length ? ('incompatible' as const) : reconciliation.pendingReview.length ? ('pending-review' as const) : status.state,
      reconciliation,
    };
  }

  /**
   * True when the harness at this location was originated by a different project
   * (its manifest `project.originId` does not match the current project). Guards
   * against silently adopting a foreign `.lilka` — for example after unlinking a
   * dedicated repository over a pre-existing embedded harness. Manifests written
   * before provenance tracking (no `originId`) are treated as belonging to the
   * project to avoid false positives on legacy data.
   */
  private async hasProvenanceMismatch(harnessRoot: string, projectId: string): Promise<boolean> {
    try {
      const manifest = await this.filesystem.readManifest(harnessRoot);
      const originId = manifest.project.originId;
      return Boolean(originId) && originId !== projectId;
    } catch {
      return false;
    }
  }

  async reconcile(projectId: string) {
    const { harnessRoot } = await this.location.resolve(projectId);
    return this.reconciliation.apply(projectId, harnessRoot);
  }

  async decideTrust(projectId: string, input: { path: string; digest: string; decision: 'trusted' | 'rejected'; reason?: string; userId?: string }) {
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
        await execFileAsync('git', ['init', '-b', 'main'], { cwd: harnessRoot, encoding: 'utf8', maxBuffer: 1024 * 1024 });
      }
      return;
    }
    // Embedded harness: only take Git ownership for composite multi-repo workspaces.
    const projectRoot = join(harnessRoot, '..');
    const inspection = await inspectGitWorkspace(projectRoot, { fresh: true });
    if (inspection.kind !== GitWorkspaceKind.RepositoryContainer || inspection.workspaceControlRepository) return;
    await execFileAsync('git', ['init', '-b', 'main'], { cwd: harnessRoot, encoding: 'utf8', maxBuffer: 1024 * 1024 });
    await invalidateGitRepositoryDiscoveryCache(projectRoot);
  }
}

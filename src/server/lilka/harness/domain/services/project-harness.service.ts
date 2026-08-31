import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { GitWorkspaceKind, inspectGitWorkspace, invalidateGitRepositoryDiscoveryCache } from '@/server/shared/helpers/git-workspace.helper';
import { type HarnessEventV1, HarnessEventV1Schema } from '@/server/shared/schemas/harness-git.schema';
import { HarnessEventJournal } from './harness-event-journal.service';
import { HarnessFilesystemStore } from './harness-filesystem.store';
import { HarnessGitStatusService } from './harness-git-status.service';
import { HarnessMigrationService } from './harness-migration.service';
import { HarnessReconciliationService } from './harness-reconciliation.service';

const execFileAsync = promisify(execFile);

@Injectable()
export class ProjectHarnessService {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly snapshots: BuildProjectSnapshotUseCase,
    private readonly filesystem: HarnessFilesystemStore,
    private readonly migration: HarnessMigrationService,
    private readonly journal: HarnessEventJournal,
    private readonly gitStatus: HarnessGitStatusService,
    private readonly reconciliation: HarnessReconciliationService,
  ) {}

  async initialize(projectId: string) {
    const project = await this.project(projectId);
    if (await this.filesystem.isConfigured(project.localFolderPath as string)) throw new ConflictException('The project harness is already configured');
    const snapshot = await this.snapshots.execute(projectId);
    const migrated = await this.migration.migrateV4(project.localFolderPath as string, snapshot);
    await this.ensureGitOwnership(project.localFolderPath as string);
    return { projectId, projectRef: migrated.manifest.project.id, events: migrated.events, status: await this.status(projectId) };
  }

  async migrate(projectId: string, snapshot: unknown) {
    const project = await this.project(projectId);
    if (await this.filesystem.isConfigured(project.localFolderPath as string)) throw new ConflictException('The project harness is already configured');
    const migrated = await this.migration.migrateV4(project.localFolderPath as string, snapshot);
    await this.ensureGitOwnership(project.localFolderPath as string);
    return { projectId, projectRef: migrated.manifest.project.id, events: migrated.events, status: await this.status(projectId) };
  }

  async append(projectId: string, input: Omit<HarnessEventV1, 'projectRef'>) {
    const project = await this.project(projectId);
    const manifest = await this.filesystem.readManifest(project.localFolderPath as string);
    const event = HarnessEventV1Schema.parse({ ...input, projectRef: manifest.project.id });
    return { path: await this.journal.append(project.localFolderPath as string, event), event };
  }

  async status(projectId: string) {
    const project = await this.project(projectId);
    const root = project.localFolderPath as string;
    const status = await this.gitStatus.inspect(root);
    if (!status.configured || status.state === 'incompatible') return { ...status, reconciliation: null };
    const reconciliation = await this.reconciliation.inspect(root, projectId);
    return {
      ...status,
      state: reconciliation.rejected.length ? ('incompatible' as const) : reconciliation.pendingReview.length ? ('pending-review' as const) : status.state,
      reconciliation,
    };
  }

  async reconcile(projectId: string) {
    const project = await this.project(projectId);
    return this.reconciliation.apply(projectId, project.localFolderPath as string);
  }

  async decideTrust(projectId: string, input: { path: string; digest: string; decision: 'trusted' | 'rejected'; reason?: string; userId?: string }) {
    const project = await this.project(projectId);
    await this.reconciliation.decide(projectId, project.localFolderPath as string, input);
    return this.status(projectId);
  }

  private async project(projectId: string) {
    const project = await this.projects.findById(projectId);
    if (!project) throw new NotFoundException(`Project not found: ${projectId}`);
    if (!project.localFolderPath?.trim()) throw new ConflictException('The project has no configured local workspace');
    return project;
  }

  private async ensureGitOwnership(projectRoot: string): Promise<void> {
    const inspection = await inspectGitWorkspace(projectRoot, { fresh: true });
    if (inspection.kind !== GitWorkspaceKind.RepositoryContainer || inspection.workspaceControlRepository) return;
    await execFileAsync('git', ['init', '-b', 'main'], { cwd: this.filesystem.root(projectRoot), encoding: 'utf8', maxBuffer: 1024 * 1024 });
    await invalidateGitRepositoryDiscoveryCache(projectRoot);
  }
}

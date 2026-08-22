import { cp, lstat, mkdir, readdir, readFile, realpath, rename, rm } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ChangeScopeEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope.entity';
import { ChangeScopeRepositoryEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope-repository.entity';
import { ChangeScopeFreshness, ChangeScopeStatus } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { GitWorkspaceKind, inspectGitWorkspace } from '@/server/shared/helpers/git-workspace.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { WorkspaceBundleStatus } from '../../domain/enums/workspace-lineage.enum';
import { WorkspaceBundleRepository } from '../../domain/repositories/workspace-bundle.repository';
import { WorkspaceLineageRepository } from '../../domain/repositories/workspace-lineage.repository';
import { CompositeWorkspaceFilesService } from '../../domain/services/composite-workspace-files.service';
import { ConversationWorkspaceResolverService } from '../../domain/services/conversation-workspace-resolver.service';
import { TaskCompositeWorkspaceService } from '../../domain/services/task-composite-workspace.service';
import { WorkspaceSessionGitQueueService } from '../../domain/services/workspace-session-git-queue.service';

/** Keeps active composite workspaces in sync with repositories added below their project root. */
@Injectable()
export class CompositeWorkspaceMembershipCoordinatorSeed implements OnApplicationBootstrap, OnApplicationShutdown {
  static readonly RECONCILE_INTERVAL_MS = 1_000;
  /** Number of consecutive failures at which a bundle gets a single, loud error log instead of a warn every tick. */
  static readonly QUARANTINE_LOG_THRESHOLD = 5;
  private timer: ReturnType<typeof setInterval> | null = null;
  private reconciling = false;

  constructor(
    private readonly bundles: WorkspaceBundleRepository,
    private readonly conversations: ConversationWorkspaceResolverService,
    private readonly tasks: TaskCompositeWorkspaceService,
    private readonly lineages: WorkspaceLineageRepository,
    @InjectRepository(TaskEntity) private readonly taskRepository: Repository<TaskEntity>,
    @InjectRepository(ChangeScopeEntity) private readonly scopeRepository: Repository<ChangeScopeEntity>,
    @InjectRepository(ChangeScopeRepositoryEntity) private readonly scopeMemberRepository: Repository<ChangeScopeRepositoryEntity>,
    private readonly gitQueue: WorkspaceSessionGitQueueService,
    @InjectPinoLogger(CompositeWorkspaceMembershipCoordinatorSeed.name) private readonly logger: PinoLogger,
    @Optional() private readonly workspaceFiles?: CompositeWorkspaceFilesService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.reconcile();
    this.timer = setInterval(() => void this.reconcile(), CompositeWorkspaceMembershipCoordinatorSeed.RECONCILE_INTERVAL_MS);
    this.timer.unref?.();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async reconcile(): Promise<number> {
    if (this.reconciling) return 0;
    this.reconciling = true;
    let changed = 0;
    try {
      const bundles = await this.bundles.findReconcilable();
      for (const bundle of bundles) {
        try {
          await this.gitQueue.runExclusive(`bundle:${bundle.id}`, () => this.adoptRepositoriesCreatedInActiveWorkspace(bundle));
          const before = bundle.activeCompositeRootPath ? await this.countManifestMembers(bundle.activeCompositeRootPath) : 0;
          if (bundle.rootConversationId) {
            await this.conversations.resolve(bundle.rootConversationId as UUID, bundle.projectId as UUID | undefined);
          } else if (bundle.rootTaskId) {
            const task = await this.taskRepository.findOne({ where: { id: bundle.rootTaskId } });
            if (!task) continue;
            const inspection = await inspectGitWorkspace(bundle.sourceRootPath, { fresh: true });
            if (inspection.kind !== GitWorkspaceKind.RepositoryContainer || inspection.repositories.length === 0) continue;
            const prepared = await this.tasks.prepare(task, inspection.root, inspection.repositories);
            if (task.status === TaskStatus.RUNNING) {
              for (const lineage of prepared.lineages) {
                if (!(await this.lineages.claimContinuation(lineage.id, task.id))) {
                  throw new Error(`New repository ${lineage.repositoryRelativePath ?? lineage.repositoryPath} is already in use by another task.`);
                }
              }
            }
          }
          const refreshed = await this.bundles.findById(bundle.id);
          const after = refreshed?.activeCompositeRootPath ? await this.countManifestMembers(refreshed.activeCompositeRootPath) : before;
          if (after > before) changed += after - before;
          await this.attachNewMembersToExistingScopes(bundle.id);
          if (bundle.membershipReconciliationFailureCount > 0) await this.bundles.recordReconciliationSuccess(bundle.id);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          await this.bundles.recordReconciliationFailure(bundle.id, message);
          const failureCount = bundle.membershipReconciliationFailureCount + 1;
          const logMessage = `composite workspace membership reconciliation failed bundleId="${bundle.id}" failureCount=${failureCount}: ${message}`;
          if (failureCount === CompositeWorkspaceMembershipCoordinatorSeed.QUARANTINE_LOG_THRESHOLD) this.logger.error(logMessage);
          else this.logger.warn(logMessage);
        }
      }
      return changed;
    } finally {
      this.reconciling = false;
    }
  }

  private async countManifestMembers(root: string): Promise<number> {
    try {
      const { readFile } = await import('node:fs/promises');
      const manifest = JSON.parse(await readFile(`${root}/.lilka-workspace.json`, 'utf8')) as { repositories?: unknown[] };
      return manifest.repositories?.length ?? 0;
    } catch {
      return 0;
    }
  }

  /**
   * An agent may initialise a repository directly inside its composite root.
   * Promote that directory to the selected project folder before normal
   * membership reconciliation, so the existing provisioner can replace it
   * with a managed worktree in the same session.
   */
  private async adoptRepositoriesCreatedInActiveWorkspace(bundle: {
    id: string;
    sourceRootPath: string;
    activeCompositeRootPath?: string | null;
  }): Promise<void> {
    if (!bundle.activeCompositeRootPath) return;
    const workspaceRoot = await realpath(bundle.activeCompositeRootPath);
    const sourceRoot = await realpath(bundle.sourceRootPath);
    const manifest = await this.readManifest(workspaceRoot);
    const manifested = manifest.map((path) => this.normalizeRelative(path));
    const candidates = await this.findUnmanagedRepositories(workspaceRoot, manifested);
    for (const candidate of candidates) {
      const relativePath = this.normalizeRelative(relative(workspaceRoot, candidate));
      const sourceTarget = this.safeJoin(sourceRoot, relativePath);
      if (await this.pathExists(sourceTarget)) {
        const message = `Repository created in active workspace conflicts with existing source path: ${relativePath}`;
        await this.bundles.update(bundle.id, { status: WorkspaceBundleStatus.DEGRADED, preparationError: message });
        throw new Error(message);
      }
      await this.moveAtomically(candidate, sourceTarget);
      this.logger.info(`adopted active workspace repository bundleId="${bundle.id}" path="${relativePath}"`);
    }
  }

  private async readManifest(workspaceRoot: string): Promise<string[]> {
    try {
      const manifest = JSON.parse(await readFile(join(workspaceRoot, '.lilka-workspace.json'), 'utf8')) as {
        repositories?: Array<{ repositoryRelativePath?: unknown }>;
      };
      return (manifest.repositories ?? []).map((member) => member.repositoryRelativePath).filter((path): path is string => typeof path === 'string');
    } catch {
      return [];
    }
  }

  private async findUnmanagedRepositories(workspaceRoot: string, manifested: string[]): Promise<string[]> {
    const found: string[] = [];
    const visit = async (directory: string): Promise<void> => {
      const relativeDirectory = this.normalizeRelative(relative(workspaceRoot, directory));
      if (relativeDirectory && manifested.some((path) => relativeDirectory === path || relativeDirectory.startsWith(`${path}${sep}`))) return;
      const entries = await readdir(directory, { withFileTypes: true });
      if (relativeDirectory && entries.some((entry) => entry.name === '.git')) {
        found.push(directory);
        return;
      }
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name === '.git' || entry.name === '.lilka-tmp') continue;
        await visit(join(directory, entry.name));
      }
    };
    await visit(workspaceRoot);
    return found.sort();
  }

  private async moveAtomically(source: string, target: string): Promise<void> {
    await mkdir(dirname(target), { recursive: true });
    try {
      await rename(source, target);
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
    }
    const staging = `${target}.lilka-adopt-${process.pid}-${Date.now()}`;
    try {
      await cp(source, staging, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
      if (await this.pathExists(target)) throw new Error(`Repository adoption target appeared concurrently: ${target}`);
      await rename(staging, target);
      await rm(source, { recursive: true, force: false });
    } catch (error) {
      await rm(staging, { recursive: true, force: true });
      throw error;
    }
  }

  private normalizeRelative(value: string): string {
    return value === '.'
      ? ''
      : value
          .split(/[\\/]+/)
          .filter(Boolean)
          .join(sep);
  }

  private safeJoin(root: string, relativePath: string): string {
    const target = resolve(root, relativePath);
    if (target === root || !target.startsWith(`${root}${sep}`)) throw new Error(`Unsafe active workspace repository path: ${relativePath}`);
    return target;
  }

  private async pathExists(path: string): Promise<boolean> {
    try {
      await lstat(path);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  private async attachNewMembersToExistingScopes(bundleId: string): Promise<void> {
    const bundle = await this.bundles.findById(bundleId);
    const [lineages, existingMembers] = await Promise.all([
      this.lineages.findByBundleId(bundleId),
      this.scopeMemberRepository.find({ where: { workspaceBundleId: bundleId } }),
    ]);
    const workspaceFiles =
      bundle?.activeCompositeRootPath && lineages.length && this.workspaceFiles
        ? await this.workspaceFiles.prepare({
            projectRoot: bundle.sourceRootPath,
            workspaceRoot: bundle.activeCompositeRootPath,
            repositoryRelativePaths: lineages.map((lineage) => lineage.repositoryRelativePath ?? '.'),
          })
        : null;
    const scopeIds = [...new Set(existingMembers.map((member) => member.scopeId))];
    if (scopeIds.length === 0) return;
    const activeScopes = await this.scopeRepository
      .createQueryBuilder('scope')
      .where('scope.id IN (:...scopeIds)', { scopeIds })
      .andWhere('scope.status NOT IN (:...terminalStatuses)', {
        terminalStatuses: [ChangeScopeStatus.INTEGRATED, ChangeScopeStatus.ABANDONED],
      })
      .getMany();
    const existingKeys = new Set(existingMembers.map((member) => `${member.scopeId}\0${member.repositoryId}`));
    for (const scope of activeScopes) {
      let attached = false;
      for (const lineage of lineages) {
        if (!lineage.activeWorktreePath) continue;
        const repositoryId = lineage.repositoryId ?? lineage.id;
        const key = `${scope.id}\0${repositoryId}`;
        if (existingKeys.has(key)) continue;
        await this.scopeMemberRepository
          .createQueryBuilder()
          .insert()
          .values({
            scopeId: scope.id,
            repositoryId,
            repositoryRelativePath: lineage.repositoryRelativePath ?? '.',
            repositoryPath: lineage.repositoryPath,
            workspacePath: lineage.activeWorktreePath,
            workspaceBundleId: bundleId,
            lineageId: lineage.id,
            workspaceSessionId: lineage.activeSessionId ?? null,
            destinationBranch: lineage.destinationBranch,
            baseSha: lineage.continuationHeadSha || lineage.baseSha,
            headSha: lineage.continuationHeadSha || lineage.baseSha,
            status: ChangeScopeStatus.ACTIVE,
            freshness: ChangeScopeFreshness.RECONCILING,
          })
          .orIgnore()
          .execute();
        existingKeys.add(key);
        attached = true;
      }
      if (workspaceFiles) {
        const key = `${scope.id}\0${workspaceFiles.repositoryId}`;
        if (!existingKeys.has(key)) {
          await this.scopeMemberRepository
            .createQueryBuilder()
            .insert()
            .values({
              scopeId: scope.id,
              ...workspaceFiles,
              workspaceBundleId: bundleId,
              lineageId: null,
              workspaceSessionId: null,
              headSha: workspaceFiles.baseSha,
              status: ChangeScopeStatus.ACTIVE,
              freshness: ChangeScopeFreshness.RECONCILING,
            })
            .orIgnore()
            .execute();
          existingKeys.add(key);
          attached = true;
        }
      }
      if (attached) {
        await this.scopeRepository.increment({ id: scope.id }, 'changeVersion', 1);
        await this.scopeRepository.update(scope.id, {
          freshness: ChangeScopeFreshness.RECONCILING,
          lastMeaningfulActivityAt: new Date(),
        });
      }
    }
  }
}

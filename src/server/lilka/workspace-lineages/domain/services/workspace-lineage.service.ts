import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, In, Repository } from 'typeorm';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/domain/services/execution-trace.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskRevisionEntity } from '../entities/task-revision.entity';
import { WorkspaceLineageEntity } from '../entities/workspace-lineage.entity';
import { TaskRevisionExecutionStatus, TaskRevisionReviewStatus, WorkspaceLineageStatus, WorkspaceStrategy } from '../enums/workspace-lineage.enum';
import { TaskRevisionRepository } from '../repositories/task-revision.repository';
import { WorkspaceLineageRepository } from '../repositories/workspace-lineage.repository';
import { WorkspaceGitConcurrentRefUpdateError, WorkspaceGitService } from './workspace-git.service';

type PreparedWorkspace = {
  lineage: WorkspaceLineageEntity;
  strategy: WorkspaceStrategy;
  baseSha: string;
  destinationBranch: string;
};

@Injectable()
export class WorkspaceLineageService {
  static readonly DEFAULT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
  private readonly promotionQueues = new Map<string, Promise<void>>();

  constructor(
    @InjectPinoLogger(WorkspaceLineageService.name)
    private readonly logger: PinoLogger,
    @InjectRepository(TaskEntity)
    private readonly tasks: Repository<TaskEntity>,
    private readonly lineages: WorkspaceLineageRepository,
    private readonly revisions: TaskRevisionRepository,
    private readonly git: WorkspaceGitService,
    @Optional() private readonly traces?: ExecutionTraceService,
    @Optional() private readonly dataSource?: DataSource,
  ) {}

  async initializeTask(task: TaskEntity, requestedStrategy?: WorkspaceStrategy): Promise<TaskEntity> {
    this.logger.info(`input=${JSON.stringify({ taskId: task.id, requestedStrategy })}`);
    if (!task.useWorktree) return task;
    const parent = await this.resolveParentTask(task);
    const workspaceStrategy = requestedStrategy ?? (parent ? WorkspaceStrategy.INHERIT : WorkspaceStrategy.NEW);
    await this.tasks.update(task.id, { workspaceStrategy });
    const result = (await this.tasks.findOne({ where: { id: task.id }, relations: ['agency'] })) ?? { ...task, workspaceStrategy };
    this.logger.info(`completed strategy="${workspaceStrategy}"`);
    return result;
  }

  async prepareTaskWorkspace(task: TaskEntity): Promise<PreparedWorkspace> {
    this.logger.info(`input=taskId="${task.id}"`);
    if (!task.useWorktree || !task.context?.currentPath) {
      throw new Error(`Task ${task.id} has no repository workspace configured.`);
    }
    if (task.workspaceLineageId && task.workspaceBaseSha) {
      const existing = await this.lineages.findById(task.workspaceLineageId);
      if (existing) {
        await this.assertTaskCanUseLineage(task, existing);
        const claimed = await this.claimInheritedLineage(existing, task.id);
        if (!claimed) {
          throw new Error(`Workspace lineage ${existing.id} is already being continued by another active task.`);
        }
        return {
          lineage: existing,
          strategy: task.workspaceStrategy ?? WorkspaceStrategy.NEW,
          baseSha: task.workspaceBaseSha,
          destinationBranch: existing.destinationBranch,
        };
      }
    }

    const parent = await this.resolveParentTask(task);
    let strategy = task.workspaceStrategy ?? (parent ? WorkspaceStrategy.INHERIT : WorkspaceStrategy.NEW);
    const parentRevision = parent ? await this.revisions.findByTaskId(parent.id) : null;
    if (parent && !parentRevision) {
      throw new Error(`Task ${task.id} cannot continue workspace from task ${parent.id} before the parent has an immutable revision.`);
    }

    if (strategy === WorkspaceStrategy.INHERIT && parentRevision) {
      const activeSibling = await this.tasks.findOne({
        where: {
          workspaceLineageId: parentRevision.lineageId,
          status: In([TaskStatus.PENDING, TaskStatus.RUNNING]),
        },
      });
      if (activeSibling && activeSibling.id !== task.id) strategy = WorkspaceStrategy.FORK;
    }

    let prepared: PreparedWorkspace;
    if (strategy === WorkspaceStrategy.INHERIT && parentRevision) {
      const inherited = await this.prepareInherited(parentRevision);
      await this.assertTaskCanUseLineage(task, inherited.lineage);
      if (await this.claimInheritedLineage(inherited.lineage, task.id)) {
        prepared = inherited;
      } else {
        strategy = WorkspaceStrategy.FORK;
        prepared = await this.prepareFork(task, parentRevision);
      }
    } else {
      prepared = strategy === WorkspaceStrategy.FORK && parentRevision ? await this.prepareFork(task, parentRevision) : await this.prepareNew(task);
    }

    await this.tasks.update(task.id, {
      workspaceLineageId: prepared.lineage.id,
      workspaceStrategy: prepared.strategy,
      workspaceBaseSha: prepared.baseSha,
      parentRevisionId: parentRevision?.id ?? null,
    });
    await this.trace(task.id, 'workspace.lineage.attached', {
      lineageId: prepared.lineage.id,
      strategy: prepared.strategy,
      baseSha: prepared.baseSha,
      parentRevisionId: parentRevision?.id ?? null,
    });
    this.logger.info(`completed lineageId="${prepared.lineage.id}" strategy="${prepared.strategy}"`);
    return prepared;
  }

  async registerWorktree(taskId: string, lineageId: string, worktreePath: string, branch: string): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ taskId, lineageId, worktreePath, branch })}`);
    await this.lineages.update(lineageId, { activeWorktreePath: worktreePath, activeBranch: branch });
    await this.trace(taskId, 'workspace.worktree.retained', { lineageId, worktreePath, branch });
    this.logger.info('completed');
  }

  async recordRevision(input: {
    task: TaskEntity;
    executionAttemptId: string;
    lineageId: string;
    baseSha: string;
    headSha: string;
    branch: string;
    worktreePath: string;
    executionStatus: TaskRevisionExecutionStatus;
    validationSummary?: string | null;
  }): Promise<TaskRevisionEntity> {
    this.logger.info(
      `input=${JSON.stringify({
        taskId: input.task.id,
        executionAttemptId: input.executionAttemptId,
        lineageId: input.lineageId,
        headSha: input.headSha,
      })}`,
    );
    const lineage = await this.requireLineage(input.lineageId);
    await this.assertTaskCanUseLineage(input.task, lineage);
    const existingAttempt = await this.revisions.findByExecutionAttempt(input.task.id, input.executionAttemptId);
    if (existingAttempt) this.assertRevisionAttemptMatches(existingAttempt, input);
    // Reconciliation must not depend on the worktree still being readable after
    // the original transaction committed. Reuse the immutable snapshot for an
    // already-recorded attempt; only a genuinely new attempt reads Git.
    const changedFiles = existingAttempt?.changedFiles ?? (await this.git.changedFiles(input.worktreePath, input.baseSha, input.headSha));
    const retentionUntil = new Date(Date.now() + WorkspaceLineageService.DEFAULT_RETENTION_MS);
    const revision = this.dataSource
      ? await this.persistRevisionTransaction(input, changedFiles, retentionUntil)
      : await this.persistRevisionFallback(input, changedFiles, retentionUntil);
    await this.trace(input.task.id, 'workspace.revision.created', {
      revisionId: revision.id,
      lineageId: input.lineageId,
      baseSha: input.baseSha,
      headSha: input.headSha,
      changedFiles,
      executionAttemptId: input.executionAttemptId,
      reviewStatus: revision.reviewStatus,
      retentionUntil,
    });
    this.logger.info(`completed revisionId="${revision.id}"`);
    return revision;
  }

  async queryRevisionByTask(taskId: string): Promise<{ revision: TaskRevisionEntity; lineage: WorkspaceLineageEntity } | null> {
    this.logger.info(`input=taskId="${taskId}"`);
    const revision = await this.revisions.findByTaskId(taskId);
    if (!revision) return null;
    const lineage = await this.lineages.findById(revision.lineageId);
    const result = lineage ? { revision, lineage } : null;
    this.logger.info(`completed found=${Boolean(result)}`);
    return result;
  }

  async reviewRevision(
    revisionId: string,
    status: TaskRevisionReviewStatus.APPROVED | TaskRevisionReviewStatus.REJECTED,
    input?: { reviewedBy?: string | null; note?: string | null },
  ): Promise<TaskRevisionEntity> {
    this.logger.info(`input=${JSON.stringify({ revisionId, status })}`);
    const revision = await this.requireRevision(revisionId);
    if (revision.reviewStatus === TaskRevisionReviewStatus.PROMOTED) {
      throw new Error(`Revision ${revisionId} is already promoted and its review state is immutable.`);
    }
    const result = await this.revisions.updateReview(revisionId, {
      reviewStatus: status,
      reviewedBy: input?.reviewedBy ?? null,
      reviewNote: input?.note ?? null,
      reviewedAt: new Date(),
      promotionError: null,
    });
    if (!result) throw new Error(`Revision ${revisionId} disappeared during review.`);
    await this.trace(revision.taskId, 'workspace.revision.reviewed', {
      revisionId,
      reviewStatus: status,
      reviewedBy: input?.reviewedBy ?? null,
      note: input?.note ?? null,
    });
    this.logger.info('completed');
    return result;
  }

  async promoteRevision(revisionId: string): Promise<{ promoted: boolean; revision: TaskRevisionEntity; error?: string }> {
    this.logger.info(`input=revisionId="${revisionId}"`);
    const initialRevision = await this.requireRevision(revisionId);
    const initialLineage = await this.requireLineage(initialRevision.lineageId);
    const lockKey = `${await this.git.canonicalRepositoryPath(initialLineage.repositoryPath)}\0${initialLineage.destinationBranch}`;
    return this.serializePromotion(lockKey, () => this.promoteRevisionSerialized(revisionId));
  }

  private async promoteRevisionSerialized(revisionId: string): Promise<{ promoted: boolean; revision: TaskRevisionEntity; error?: string }> {
    const revision = await this.requireRevision(revisionId);
    const lineage = await this.requireLineage(revision.lineageId);
    if (revision.reviewStatus !== TaskRevisionReviewStatus.APPROVED && revision.reviewStatus !== TaskRevisionReviewStatus.PROMOTED) {
      throw new Error(`Revision ${revisionId} must be approved before promotion.`);
    }
    try {
      const currentBranch = await this.git.currentBranch(lineage.repositoryPath);
      if (currentBranch !== lineage.destinationBranch) {
        throw new Error(`Destination branch "${lineage.destinationBranch}" is not checked out (current: "${currentBranch || 'detached'}").`);
      }
      await this.git.resolveCommit(lineage.repositoryPath, revision.headSha);
      const currentDestinationSha = await this.git.resolveCommit(lineage.repositoryPath, lineage.destinationBranch);
      if (revision.reviewStatus === TaskRevisionReviewStatus.PROMOTED) {
        if (!(await this.git.isAncestor(lineage.repositoryPath, revision.headSha, currentDestinationSha))) {
          throw new Error(`Revision ${revision.id} is marked promoted but ${revision.headSha} is not reachable from ${lineage.destinationBranch}.`);
        }
        return { promoted: true, revision };
      }
      if (await this.git.isAncestor(lineage.repositoryPath, revision.headSha, currentDestinationSha)) {
        const reconciled = await this.persistPromotionReconciliation(revision, lineage, new Date());
        if (!reconciled) throw new Error(`Revision ${revision.id} disappeared during promotion reconciliation.`);
        return { promoted: true, revision: reconciled };
      }
      if (await this.git.hasUncommittedChanges(lineage.repositoryPath)) {
        throw new Error(`Destination repository "${lineage.repositoryPath}" has uncommitted changes.`);
      }
      let promotedHeadSha = '';
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const destinationSha = await this.git.resolveCommit(lineage.repositoryPath, lineage.destinationBranch);
        if (!(await this.git.isAncestor(lineage.repositoryPath, lineage.baseSha, destinationSha))) {
          throw new Error(`Destination branch no longer descends from lineage base ${lineage.baseSha}.`);
        }
        try {
          promotedHeadSha = await this.git.promoteRevisionAtomically(lineage.repositoryPath, lineage.destinationBranch, destinationSha, revision.headSha);
          break;
        } catch (error) {
          if (!(error instanceof WorkspaceGitConcurrentRefUpdateError) || attempt === 3) throw error;
        }
      }
      const promotedAt = new Date();
      const promoted = await this.persistPromotionReconciliation(revision, lineage, promotedAt);
      if (!promoted) throw new Error(`Revision ${revision.id} disappeared during promotion.`);
      await this.trace(revision.taskId, 'workspace.revision.promoted', {
        revisionId,
        lineageId: lineage.id,
        revisionHeadSha: revision.headSha,
        destinationHeadSha: promotedHeadSha,
      });
      this.logger.info('completed promoted=true');
      return { promoted: true, revision: promoted };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const retained = await this.revisions.updateReview(revision.id, {
        reviewStatus: revision.reviewStatus,
        promotionError: message,
      });
      await this.trace(revision.taskId, 'workspace.revision.promotion_failed', {
        revisionId,
        lineageId: lineage.id,
        error: message,
      });
      this.logger.warn(`revisionId="${revisionId}" promotion failed: ${message}`);
      return { promoted: false, revision: retained ?? revision, error: message };
    }
  }

  async cleanupLineage(lineageId: string): Promise<{ cleaned: boolean; reason?: string }> {
    this.logger.info(`input=lineageId="${lineageId}"`);
    const lineage = await this.requireLineage(lineageId);
    const activeTasks = await this.tasks.count({
      where: { workspaceLineageId: lineageId, status: In([TaskStatus.PENDING, TaskStatus.RUNNING]) },
    });
    if (activeTasks > 0) return { cleaned: false, reason: `${activeTasks} task(s) still active in this lineage.` };
    const revisions = await this.revisions.findByLineageId(lineageId);
    const insideRetention = Boolean(lineage.retentionUntil && lineage.retentionUntil.getTime() > Date.now());
    const hasUnpromoted = revisions.some((revision) => revision.reviewStatus !== TaskRevisionReviewStatus.PROMOTED);
    if (lineage.status !== WorkspaceLineageStatus.ABANDONED && hasUnpromoted && insideRetention) {
      return { cleaned: false, reason: 'Unpromoted revisions are still inside the retention window.' };
    }

    const paths = new Set(revisions.map((revision) => revision.worktreePath).filter((path): path is string => Boolean(path)));
    if (lineage.activeWorktreePath) paths.add(lineage.activeWorktreePath);
    for (const path of paths) {
      const removed = await this.git.removeCleanWorktree(lineage.repositoryPath, path);
      if (!removed) return { cleaned: false, reason: `Worktree "${path}" is dirty and was preserved.` };
    }
    await this.lineages.update(lineageId, { activeWorktreePath: null, activeBranch: null });
    this.logger.info('completed cleaned=true');
    return { cleaned: true };
  }

  async abandonLineage(lineageId: string): Promise<WorkspaceLineageEntity> {
    this.logger.info(`input=lineageId="${lineageId}"`);
    const result = await this.lineages.update(lineageId, {
      status: WorkspaceLineageStatus.ABANDONED,
      abandonedAt: new Date(),
    });
    if (!result) throw new Error(`Workspace lineage ${lineageId} not found.`);
    this.logger.info('completed');
    return result;
  }

  private async prepareInherited(parentRevision: TaskRevisionEntity): Promise<PreparedWorkspace> {
    const lineage = await this.requireLineage(parentRevision.lineageId);
    return {
      lineage,
      strategy: WorkspaceStrategy.INHERIT,
      baseSha: parentRevision.headSha,
      destinationBranch: lineage.destinationBranch,
    };
  }

  private async prepareFork(task: TaskEntity, parentRevision: TaskRevisionEntity): Promise<PreparedWorkspace> {
    const parentLineage = await this.requireLineage(parentRevision.lineageId);
    await this.assertTaskCanUseLineage(task, parentLineage);
    const lineage = await this.lineages.create({
      projectId: parentLineage.projectId ?? null,
      repositoryPath: parentLineage.repositoryPath,
      rootTaskId: task.id,
      parentLineageId: parentLineage.id,
      forkedFromRevisionId: parentRevision.id,
      destinationBranch: parentLineage.destinationBranch,
      baseSha: parentRevision.headSha,
      continuationHeadSha: parentRevision.headSha,
      activeTaskId: task.id,
      status: WorkspaceLineageStatus.ACTIVE,
    });
    return { lineage, strategy: WorkspaceStrategy.FORK, baseSha: parentRevision.headSha, destinationBranch: lineage.destinationBranch };
  }

  private async prepareNew(task: TaskEntity): Promise<PreparedWorkspace> {
    const repositoryPath = task.context?.currentPath;
    if (!repositoryPath) throw new Error(`Task ${task.id} has no repository path.`);
    const canonicalRepositoryPath = await this.git.canonicalRepositoryPath(repositoryPath);
    const destinationBranch = task.worktreeBaseBranch?.trim() || (await this.git.currentBranch(canonicalRepositoryPath));
    if (!destinationBranch) throw new Error(`Task ${task.id} cannot create a lineage from a detached repository.`);
    const baseSha = await this.git.resolveCommit(canonicalRepositoryPath, destinationBranch);
    const lineage = await this.lineages.create({
      projectId: task.projectId ?? null,
      repositoryPath: canonicalRepositoryPath,
      rootTaskId: task.id,
      destinationBranch,
      baseSha,
      continuationHeadSha: baseSha,
      activeTaskId: task.id,
      status: WorkspaceLineageStatus.ACTIVE,
    });
    return { lineage, strategy: WorkspaceStrategy.NEW, baseSha, destinationBranch };
  }

  private async resolveParentTask(task: TaskEntity): Promise<TaskEntity | null> {
    const parentTaskId = task.spawnedByTaskId ?? task.dependsOnTaskId;
    return parentTaskId ? this.tasks.findOne({ where: { id: parentTaskId } }) : null;
  }

  private async requireRevision(id: string): Promise<TaskRevisionEntity> {
    const revision = await this.revisions.findById(id);
    if (!revision) throw new Error(`Task revision ${id} not found.`);
    return revision;
  }

  private async claimInheritedLineage(lineage: WorkspaceLineageEntity, taskId: string): Promise<boolean> {
    if (lineage.activeTaskId && lineage.activeTaskId !== taskId) {
      const activeTask = await this.tasks.findOne({ where: { id: lineage.activeTaskId } });
      if (activeTask && (activeTask.status === TaskStatus.PENDING || activeTask.status === TaskStatus.RUNNING)) return false;
      await this.lineages.releaseContinuation(lineage.id, lineage.activeTaskId);
    }
    return this.lineages.claimContinuation(lineage.id, taskId);
  }

  private async requireLineage(id: string): Promise<WorkspaceLineageEntity> {
    const lineage = await this.lineages.findById(id);
    if (!lineage) throw new Error(`Workspace lineage ${id} not found.`);
    return lineage;
  }

  private async assertTaskCanUseLineage(task: TaskEntity, lineage: WorkspaceLineageEntity): Promise<void> {
    const taskProjectId = task.projectId ?? null;
    const lineageProjectId = lineage.projectId ?? null;
    if (taskProjectId !== lineageProjectId) {
      throw new Error(
        `Task ${task.id} belongs to project "${taskProjectId ?? 'none'}" and cannot use lineage ${lineage.id} from project "${lineageProjectId ?? 'none'}".`,
      );
    }
    const requestedPath = task.context?.currentPath;
    if (!requestedPath) throw new Error(`Task ${task.id} has no repository path.`);
    const [requestedRepository, lineageRepository] = await Promise.all([
      this.git.canonicalRepositoryPath(requestedPath),
      this.git.canonicalRepositoryPath(lineage.repositoryPath),
    ]);
    if (requestedRepository !== lineageRepository) {
      throw new Error(`Task ${task.id} repository "${requestedRepository}" does not match lineage ${lineage.id} repository "${lineageRepository}".`);
    }
  }

  private assertRevisionAttemptMatches(
    revision: TaskRevisionEntity,
    input: {
      task: TaskEntity;
      executionAttemptId: string;
      lineageId: string;
      baseSha: string;
      headSha: string;
    },
  ): void {
    if (
      revision.taskId !== input.task.id ||
      revision.executionAttemptId !== input.executionAttemptId ||
      revision.lineageId !== input.lineageId ||
      revision.baseSha !== input.baseSha ||
      revision.headSha !== input.headSha
    ) {
      throw new Error(`Execution attempt "${input.executionAttemptId}" was already recorded with different immutable revision data.`);
    }
  }

  private async persistRevisionTransaction(
    input: {
      task: TaskEntity;
      executionAttemptId: string;
      lineageId: string;
      baseSha: string;
      headSha: string;
      branch: string;
      worktreePath: string;
      executionStatus: TaskRevisionExecutionStatus;
      validationSummary?: string | null;
    },
    changedFiles: string[],
    retentionUntil: Date,
  ): Promise<TaskRevisionEntity> {
    if (!this.dataSource) throw new Error('Data source is required for transactional revision persistence.');
    try {
      return await this.dataSource.transaction(async (manager) => {
        const revisionRepository = manager.getRepository(TaskRevisionEntity);
        const existing = await revisionRepository.findOne({
          where: { taskId: input.task.id, executionAttemptId: input.executionAttemptId },
        });
        let revision = existing;
        if (revision) {
          this.assertRevisionAttemptMatches(revision, input);
        } else {
          const latest = await revisionRepository.findOne({
            where: { taskId: input.task.id },
            order: { attempt: 'DESC' },
          });
          revision = await revisionRepository.save(
            revisionRepository.create({
              taskId: input.task.id,
              attempt: (latest?.attempt ?? 0) + 1,
              executionAttemptId: input.executionAttemptId,
              lineageId: input.lineageId,
              baseSha: input.baseSha,
              headSha: input.headSha,
              branch: input.branch,
              worktreePath: input.worktreePath,
              changedFiles,
              validationSummary: input.validationSummary ?? null,
              executionStatus: input.executionStatus,
              traceId: input.task.debugTraceId ?? null,
              reviewStatus: TaskRevisionReviewStatus.UNREVIEWED,
            }),
          );
        }
        await manager.getRepository(WorkspaceLineageEntity).update(input.lineageId, {
          continuationHeadSha: input.headSha,
          activeWorktreePath: input.worktreePath,
          activeBranch: input.branch,
          activeTaskId: null,
          retentionUntil,
          status: WorkspaceLineageStatus.ACTIVE,
        });
        await manager.getRepository(TaskEntity).update(input.task.id, {
          taskRevisionId: revision.id,
          worktreeHeadSha: input.headSha,
          worktreePath: input.worktreePath,
        });
        return revision;
      });
    } catch (error) {
      const existing = await this.revisions.findByExecutionAttempt(input.task.id, input.executionAttemptId);
      if (!existing) throw error;
      this.assertRevisionAttemptMatches(existing, input);
      return this.dataSource.transaction(async (manager) => {
        await manager.getRepository(WorkspaceLineageEntity).update(input.lineageId, {
          continuationHeadSha: input.headSha,
          activeWorktreePath: input.worktreePath,
          activeBranch: input.branch,
          activeTaskId: null,
          retentionUntil,
          status: WorkspaceLineageStatus.ACTIVE,
        });
        await manager.getRepository(TaskEntity).update(input.task.id, {
          taskRevisionId: existing.id,
          worktreeHeadSha: input.headSha,
          worktreePath: input.worktreePath,
        });
        return existing;
      });
    }
  }

  private async persistRevisionFallback(
    input: {
      task: TaskEntity;
      executionAttemptId: string;
      lineageId: string;
      baseSha: string;
      headSha: string;
      branch: string;
      worktreePath: string;
      executionStatus: TaskRevisionExecutionStatus;
      validationSummary?: string | null;
    },
    changedFiles: string[],
    retentionUntil: Date,
  ): Promise<TaskRevisionEntity> {
    const existing = await this.revisions.findByExecutionAttempt(input.task.id, input.executionAttemptId);
    let revision = existing;
    if (revision) {
      this.assertRevisionAttemptMatches(revision, input);
    } else {
      const latest = await this.revisions.findByTaskId(input.task.id);
      revision = await this.revisions.create({
        taskId: input.task.id,
        attempt: (latest?.attempt ?? 0) + 1,
        executionAttemptId: input.executionAttemptId,
        lineageId: input.lineageId,
        baseSha: input.baseSha,
        headSha: input.headSha,
        branch: input.branch,
        worktreePath: input.worktreePath,
        changedFiles,
        validationSummary: input.validationSummary ?? null,
        executionStatus: input.executionStatus,
        traceId: input.task.debugTraceId ?? null,
        reviewStatus: TaskRevisionReviewStatus.UNREVIEWED,
      });
    }
    await this.lineages.update(input.lineageId, {
      continuationHeadSha: input.headSha,
      activeWorktreePath: input.worktreePath,
      activeBranch: input.branch,
      activeTaskId: null,
      retentionUntil,
      status: WorkspaceLineageStatus.ACTIVE,
    });
    await this.tasks.update(input.task.id, {
      taskRevisionId: revision.id,
      worktreeHeadSha: input.headSha,
      worktreePath: input.worktreePath,
    });
    await this.lineages.releaseContinuation(input.lineageId, input.task.id);
    return revision;
  }

  private async persistPromotionReconciliation(
    revision: TaskRevisionEntity,
    lineage: WorkspaceLineageEntity,
    promotedAt: Date,
  ): Promise<TaskRevisionEntity | null> {
    if (!this.dataSource) {
      const promoted = await this.revisions.updateReview(revision.id, {
        reviewStatus: TaskRevisionReviewStatus.PROMOTED,
        promotedAt,
        promotionError: null,
      });
      await this.lineages.update(lineage.id, {
        promotedRevisionId: revision.id,
        promotedAt,
        status: revision.headSha === lineage.continuationHeadSha ? WorkspaceLineageStatus.PROMOTED : WorkspaceLineageStatus.ACTIVE,
      });
      return promoted;
    }
    return this.dataSource.transaction(async (manager) => {
      await manager.getRepository(TaskRevisionEntity).update(revision.id, {
        reviewStatus: TaskRevisionReviewStatus.PROMOTED,
        promotedAt,
        promotionError: null,
      });
      await manager.getRepository(WorkspaceLineageEntity).update(lineage.id, {
        promotedRevisionId: revision.id,
        promotedAt,
        status: revision.headSha === lineage.continuationHeadSha ? WorkspaceLineageStatus.PROMOTED : WorkspaceLineageStatus.ACTIVE,
      });
      return manager.getRepository(TaskRevisionEntity).findOne({ where: { id: revision.id } });
    });
  }

  private async serializePromotion<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const prior = this.promotionQueues.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const queued = prior.catch(() => undefined).then(() => current);
    this.promotionQueues.set(key, queued);
    await prior.catch(() => undefined);
    try {
      return await operation();
    } finally {
      release();
      if (this.promotionQueues.get(key) === queued) this.promotionQueues.delete(key);
    }
  }

  private async trace(taskId: string, type: string, payload: unknown): Promise<void> {
    try {
      await this.traces?.appendTaskEvent(taskId, { type, source: 'workspace', payload });
    } catch (error) {
      this.logger.warn(`taskId="${taskId}" workspace trace failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

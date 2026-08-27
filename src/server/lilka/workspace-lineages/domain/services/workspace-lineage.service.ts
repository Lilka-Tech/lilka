import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, In, Repository } from 'typeorm';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/domain/services/execution-trace.service';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { TaskRevisionEntity } from '../entities/task-revision.entity';
import { WorkspaceLineageEntity } from '../entities/workspace-lineage.entity';
import { WorkspaceSessionEntity } from '../entities/workspace-session.entity';
import {
  TaskRevisionExecutionStatus,
  TaskRevisionKind,
  TaskRevisionReviewStatus,
  WorkspaceLineageStatus,
  WorkspaceSessionStatus,
  WorkspaceStrategy,
} from '../enums/workspace-lineage.enum';
import { TaskRevisionRepository } from '../repositories/task-revision.repository';
import { WorkspaceLineageRepository } from '../repositories/workspace-lineage.repository';
import { WorkspaceSessionRepository } from '../repositories/workspace-session.repository';
import { isGitMergeConflictFailure } from './promotion-failure.classifier';
import { WorkspaceGitConcurrentRefUpdateError, WorkspaceGitService } from './workspace-git.service';
import { WorkspacePromotionLeaseBusyError, WorkspacePromotionLeaseService } from './workspace-promotion-lease.service';
import { WorkspaceRootService } from './workspace-root.service';

type PreparedWorkspace = {
  lineage: WorkspaceLineageEntity;
  strategy: WorkspaceStrategy;
  baseSha: string;
  destinationBranch: string;
};

@Injectable()
export class WorkspaceLineageService {
  static readonly DEFAULT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
  static readonly DEFAULT_QUIESCENCE_MS = 10 * 60 * 1000;
  private readonly promotionQueues = new Map<string, Promise<void>>();
  private readonly sessionQueues = new Map<string, Promise<void>>();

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
    @Optional() @InjectRepository(MessageEntity) private readonly messages?: Repository<MessageEntity>,
    @Optional() private readonly promotionLeases?: WorkspacePromotionLeaseService,
    @Optional() private readonly sessions?: WorkspaceSessionRepository,
    @Optional() private readonly workspaceRoots?: WorkspaceRootService,
  ) {}

  async initializeTask(task: TaskEntity, requestedStrategy?: WorkspaceStrategy): Promise<TaskEntity> {
    this.logger.debug(`input=${JSON.stringify({ taskId: task.id, requestedStrategy })}`);
    if (!task.useWorktree) return task;
    const parent = await this.resolveParentTask(task);
    const workspaceStrategy = requestedStrategy ?? (parent ? WorkspaceStrategy.INHERIT : WorkspaceStrategy.NEW);
    await this.tasks.update(task.id, { workspaceStrategy });
    const result = (await this.tasks.findOne({ where: { id: task.id }, relations: ['agency'] })) ?? { ...task, workspaceStrategy };
    this.logger.debug(`completed strategy="${workspaceStrategy}"`);
    return result;
  }

  async prepareTaskWorkspace(task: TaskEntity): Promise<PreparedWorkspace> {
    this.logger.debug(`input=taskId="${task.id}"`);
    if (!task.useWorktree || !task.context?.currentPath) {
      throw new Error(`Task ${task.id} has no repository workspace configured.`);
    }
    if (task.workspaceLineageId && task.workspaceBaseSha) {
      const existing = await this.lineages.findById(task.workspaceLineageId);
      if (existing) {
        await this.assertTaskCanUseLineage(task, existing);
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
    if (strategy === WorkspaceStrategy.FORK) strategy = WorkspaceStrategy.INHERIT;
    const parentRevision = parent ? await this.revisions.findByTaskId(parent.id) : null;
    if (parent && !parentRevision) {
      throw new Error(`Task ${task.id} cannot continue workspace from task ${parent.id} before the parent has an immutable revision.`);
    }

    let prepared: PreparedWorkspace;
    if (strategy === WorkspaceStrategy.INHERIT && parentRevision) {
      const inherited = await this.prepareInherited(parentRevision);
      await this.assertTaskCanUseLineage(task, inherited.lineage);
      prepared = inherited;
    } else {
      prepared = await this.prepareNew(task);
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
    this.logger.debug(`completed lineageId="${prepared.lineage.id}" strategy="${prepared.strategy}"`);
    return prepared;
  }

  async registerWorktree(taskId: string, lineageId: string, worktreePath: string, branch: string): Promise<string | null> {
    this.logger.debug(`input=${JSON.stringify({ taskId, lineageId, worktreePath, branch })}`);
    const lineage = await this.requireLineage(lineageId);
    const session = await this.openWorkspaceSession(lineage, worktreePath, branch, lineage.continuationHeadSha);
    await this.lineages.update(lineageId, {
      activeWorktreePath: worktreePath,
      activeBranch: branch,
      lastMeaningfulActivityAt: new Date(),
      promotionEligibleAt: null,
      promotionError: null,
      status: WorkspaceLineageStatus.ACTIVE,
      activeSessionId: session?.id ?? lineage.activeSessionId ?? null,
    });
    await this.trace(taskId, 'workspace.worktree.retained', { lineageId, sessionId: session?.id ?? null, worktreePath, branch });
    this.logger.debug('completed');
    return session?.id ?? lineage.activeSessionId ?? null;
  }

  async recordRevision(input: {
    task: TaskEntity;
    executionAttemptId: string;
    lineageId: string;
    baseSha: string;
    observedStartSha?: string | null;
    headSha: string;
    branch: string;
    worktreePath: string;
    executionStatus: TaskRevisionExecutionStatus;
    validationSummary?: string | null;
    revisionSetId?: string | null;
    attempt?: number;
    kind?: TaskRevisionKind;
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
    const existingAttempt = await this.revisions.findByExecutionAttempt(input.task.id, input.executionAttemptId, input.lineageId);
    if (existingAttempt) this.assertRevisionAttemptMatches(existingAttempt, input);
    // Reconciliation must not depend on the worktree still being readable after
    // the original transaction committed. Reuse the immutable snapshot for an
    // already-recorded attempt; only a genuinely new attempt reads Git.
    const session = this.sessions
      ? ((lineage.activeSessionId ? await this.sessions.findById(lineage.activeSessionId) : null) ??
        (await this.openWorkspaceSession(lineage, input.worktreePath, input.branch, lineage.baseSha)))
      : null;
    const previousRevision = (await this.revisions.findByLineageId(input.lineageId)).at(-1) ?? null;
    const enrichedInput = {
      ...input,
      workspaceSessionId: session?.id ?? null,
      parentRevisionId: previousRevision?.id ?? null,
      observedStartSha: input.observedStartSha ?? input.baseSha,
    };
    const changedFiles = existingAttempt?.changedFiles ?? (await this.git.changedFiles(input.worktreePath, input.baseSha, input.headSha));
    const patch = existingAttempt?.patch ?? (await this.git.diffBetween(input.worktreePath, input.baseSha, input.headSha));
    const retentionUntil = new Date(Date.now() + WorkspaceLineageService.DEFAULT_RETENTION_MS);
    const activityAt = new Date();
    const promotionEligibleAt = null;
    const revision = this.dataSource
      ? await this.persistRevisionTransaction(enrichedInput, changedFiles, patch, retentionUntil, activityAt, promotionEligibleAt)
      : await this.persistRevisionFallback(enrichedInput, changedFiles, patch, retentionUntil, activityAt, promotionEligibleAt);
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
    this.logger.debug(`completed revisionId="${revision.id}"`);
    return revision;
  }

  async queryRevisionByTask(taskId: string): Promise<{ revision: TaskRevisionEntity; lineage: WorkspaceLineageEntity } | null> {
    this.logger.debug(`input=taskId="${taskId}"`);
    const revision = await this.revisions.findByTaskId(taskId);
    if (!revision) return null;
    const lineage = await this.lineages.findById(revision.lineageId);
    const result = lineage ? { revision, lineage } : null;
    this.logger.debug(`completed found=${Boolean(result)}`);
    return result;
  }

  async querySessionsByLineage(lineageId: string): Promise<WorkspaceSessionEntity[]> {
    this.logger.debug(`input=lineageId="${lineageId}"`);
    await this.requireLineage(lineageId);
    const result = this.sessions ? await this.sessions.findByLineageId(lineageId) : [];
    this.logger.debug(`completed count=${result.length}`);
    return result;
  }

  async recordMeaningfulActivity(lineageId: string, at = new Date()): Promise<WorkspaceLineageEntity> {
    const result = await this.lineages.update(lineageId, {
      lastMeaningfulActivityAt: at,
      promotionEligibleAt: null,
      promotionError: null,
      status: WorkspaceLineageStatus.ACTIVE,
    });
    if (!result) throw new Error(`Workspace lineage ${lineageId} not found.`);
    return result;
  }

  /** Prevent promotion while an agent generation is actively using this workspace. */
  async beginMeaningfulActivity(lineageId: string, at = new Date()): Promise<WorkspaceLineageEntity> {
    const result = await this.lineages.update(lineageId, {
      lastMeaningfulActivityAt: at,
      promotionEligibleAt: null,
      promotionError: null,
      status: WorkspaceLineageStatus.ACTIVE,
    });
    if (!result) throw new Error(`Workspace lineage ${lineageId} not found.`);
    return result;
  }

  async setPendingFeedback(lineageId: string, pending: boolean): Promise<WorkspaceLineageEntity> {
    const now = new Date();
    const result = await this.lineages.update(lineageId, {
      pendingFeedback: pending,
      lastMeaningfulActivityAt: now,
      promotionEligibleAt: null,
      promotionError: null,
      status: WorkspaceLineageStatus.ACTIVE,
    });
    if (!result) throw new Error(`Workspace lineage ${lineageId} not found.`);
    return result;
  }

  async deferPromotion(lineageId: string, at = new Date()): Promise<WorkspaceLineageEntity> {
    const lineage = await this.requireLineage(lineageId);
    if (lineage.status === WorkspaceLineageStatus.PROMOTED || lineage.status === WorkspaceLineageStatus.ABANDONED) return lineage;
    const result = await this.lineages.update(lineageId, {
      lastMeaningfulActivityAt: at,
      promotionEligibleAt: null,
      promotionError: null,
      status: WorkspaceLineageStatus.ACTIVE,
    });
    if (!result) throw new Error(`Workspace lineage ${lineageId} not found.`);
    if (lineage.rootTaskId) await this.trace(lineage.rootTaskId, 'workspace.promotion.deferred', { lineageId, promotionEligibleAt: null });
    return result;
  }

  async integrateNow(
    lineageId: string,
    options?: { cleanup?: boolean; preferRevision?: boolean },
  ): Promise<{ promoted: boolean; revision: TaskRevisionEntity; error?: string }> {
    await this.requireLineage(lineageId);
    const revision = await this.revisions.findLatestPromotable(lineageId);
    if (!revision) throw new Error(`Workspace lineage ${lineageId} has no completed revision to promote.`);
    const result = await this.promoteRevision(revision.id, { preferRevision: options?.preferRevision ?? true });
    if (result.promoted && options?.cleanup !== false) await this.cleanupLineage(lineageId);
    return result;
  }

  /** Legacy quiescence scheduler is disabled; the root coordinator integrates each atomic execution immediately. */
  async reconcileEligiblePromotions(_now = new Date()): Promise<{ attempted: number; promoted: number }> {
    return { attempted: 0, promoted: 0 };
  }

  /** Recovers a crash before or after the Git ref CAS but before DB reconciliation. */
  async reconcileInterruptedPromotions(): Promise<{ attempted: number; promoted: number }> {
    const interrupted = await this.lineages.findInterruptedPromotions();
    let promoted = 0;
    for (const lineage of interrupted) {
      const revision = await this.revisions.findLatestPromotable(lineage.id);
      if (!revision) {
        await this.lineages.update(lineage.id, {
          status: WorkspaceLineageStatus.PROMOTION_FAILED,
          promotionError: 'Interrupted promotion has no completed immutable revision to reconcile.',
          promotionEligibleAt: null,
        });
        continue;
      }
      try {
        if (lineage.status === WorkspaceLineageStatus.PROMOTION_FAILED) {
          const destinationSha = await this.git.resolveCommit(lineage.repositoryPath, lineage.destinationBranch);
          if (!(await this.git.isAncestor(lineage.repositoryPath, revision.headSha, destinationSha))) {
            await this.lineages.update(lineage.id, {
              promotionError: 'Promotion recovery checked: destination does not contain the revision; retry manually after resolving the original failure.',
            });
            continue;
          }
        }
        const result = await this.promoteRevision(revision.id);
        if (result.promoted) {
          promoted += 1;
          await this.cleanupLineage(lineage.id);
        }
      } catch (error) {
        if (error instanceof WorkspacePromotionLeaseBusyError) continue;
        const message = error instanceof Error ? error.message : String(error);
        await this.lineages.update(lineage.id, {
          status: WorkspaceLineageStatus.PROMOTION_FAILED,
          promotionError: message,
          promotionEligibleAt: null,
        });
      }
    }
    return { attempted: interrupted.length, promoted };
  }

  async reviewRevision(
    revisionId: string,
    status: TaskRevisionReviewStatus.APPROVED | TaskRevisionReviewStatus.REJECTED,
    input?: { reviewedBy?: string | null; note?: string | null },
  ): Promise<TaskRevisionEntity> {
    this.logger.debug(`input=${JSON.stringify({ revisionId, status })}`);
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
    this.logger.debug('completed');
    return result;
  }

  async promoteRevision(
    revisionId: string,
    options?: { keepWorkspaceOpen?: boolean; preferRevision?: boolean },
  ): Promise<{ promoted: boolean; revision: TaskRevisionEntity; error?: string }> {
    this.logger.debug(`input=revisionId="${revisionId}"`);
    const initialRevision = await this.requireRevision(revisionId);
    const initialLineage = await this.requireLineage(initialRevision.lineageId);
    const lockKey = `${await this.git.canonicalRepositoryPath(initialLineage.repositoryPath)}\0${initialLineage.destinationBranch}`;
    return this.serializePromotion(lockKey, () =>
      this.promotionLeases
        ? this.promotionLeases.withLease(lockKey, () => this.promoteRevisionSerialized(revisionId, options))
        : this.promoteRevisionSerialized(revisionId, options),
    );
  }

  async promoteRevisionLive(revisionId: string): Promise<{ promoted: boolean; revision: TaskRevisionEntity; error?: string }> {
    return this.promoteRevision(revisionId, { keepWorkspaceOpen: true });
  }

  private async promoteRevisionSerialized(
    revisionId: string,
    options?: { keepWorkspaceOpen?: boolean; preferRevision?: boolean },
  ): Promise<{ promoted: boolean; revision: TaskRevisionEntity; error?: string }> {
    const revision = await this.requireRevision(revisionId);
    const lineage = await this.requireLineage(revision.lineageId);
    const session = revision.workspaceSessionId && this.sessions ? await this.sessions.findById(revision.workspaceSessionId) : null;
    const promotionBaseSha = session?.initialSha ?? lineage.baseSha;
    if (revision.reviewStatus === TaskRevisionReviewStatus.REJECTED) throw new Error(`Revision ${revisionId} was rejected and cannot be promoted.`);
    if (lineage.pendingFeedback) throw new Error(`Workspace lineage ${lineage.id} has pending feedback.`);
    try {
      await this.lineages.update(lineage.id, { status: WorkspaceLineageStatus.PROMOTING, promotionEligibleAt: null, promotionError: null });
      await this.git.resolveCommit(lineage.repositoryPath, revision.headSha);
      const currentDestinationSha = await this.git.resolveCommit(lineage.repositoryPath, lineage.destinationBranch);
      if (revision.reviewStatus === TaskRevisionReviewStatus.PROMOTED) {
        if (!(await this.git.isAncestor(lineage.repositoryPath, revision.headSha, currentDestinationSha))) {
          throw new Error(`Revision ${revision.id} is marked promoted but ${revision.headSha} is not reachable from ${lineage.destinationBranch}.`);
        }
        const reconciled = await this.persistPromotionReconciliation(revision, lineage, revision.promotedAt ?? new Date(), currentDestinationSha, options);
        if (!reconciled) throw new Error(`Revision ${revision.id} disappeared during promotion reconciliation.`);
        await this.ensureIntegrationEvent(lineage, reconciled, currentDestinationSha, reconciled.promotedAt ?? new Date());
        return { promoted: true, revision: reconciled };
      }
      if (await this.git.isAncestor(lineage.repositoryPath, revision.headSha, currentDestinationSha)) {
        const reconciled = await this.persistPromotionReconciliation(revision, lineage, new Date(), currentDestinationSha, options);
        if (!reconciled) throw new Error(`Revision ${revision.id} disappeared during promotion reconciliation.`);
        await this.ensureIntegrationEvent(lineage, reconciled, currentDestinationSha, reconciled.promotedAt ?? new Date());
        return { promoted: true, revision: reconciled };
      }
      const destinationDirty = await this.git.hasUncommittedChanges(lineage.repositoryPath);
      const destinationSha = await this.git.resolveCommit(lineage.repositoryPath, lineage.destinationBranch);
      if (!options?.preferRevision) await this.git.assertMergeable(lineage.repositoryPath, destinationSha, revision.headSha);
      let promotedHeadSha = '';
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const expectedDestinationSha = await this.git.resolveCommit(lineage.repositoryPath, lineage.destinationBranch);
        try {
          promotedHeadSha = await this.git.promoteRevisionAtomically(
            lineage.repositoryPath,
            lineage.destinationBranch,
            expectedDestinationSha,
            promotionBaseSha,
            revision.headSha,
            !destinationDirty,
            options?.preferRevision ?? false,
          );
          break;
        } catch (error) {
          if (!(error instanceof WorkspaceGitConcurrentRefUpdateError) || attempt === 3) throw error;
        }
      }
      const promotedAt = new Date();
      const promoted = await this.persistPromotionReconciliation(revision, lineage, promotedAt, promotedHeadSha, options);
      if (!promoted) throw new Error(`Revision ${revision.id} disappeared during promotion.`);
      await this.ensureIntegrationEvent(lineage, promoted, promotedHeadSha, promotedAt);
      await this.trace(revision.taskId, 'workspace.revision.promoted', {
        revisionId,
        lineageId: lineage.id,
        revisionHeadSha: revision.headSha,
        destinationHeadSha: promotedHeadSha,
      });
      this.logger.info('completed promoted=true');
      return { promoted: true, revision: promoted };
    } catch (error) {
      let message = error instanceof Error ? error.message : String(error);
      try {
        const destinationSha = await this.git.resolveCommit(lineage.repositoryPath, lineage.destinationBranch);
        if (await this.git.isAncestor(lineage.repositoryPath, revision.headSha, destinationSha)) {
          message = `Git ref advanced; database reconciliation pending: ${message}`;
        }
      } catch {
        // Preserve the original failure when Git itself cannot be inspected.
      }
      const retained = await this.revisions.updateReview(revision.id, {
        reviewStatus: revision.reviewStatus,
        promotionError: message,
      });
      await this.trace(revision.taskId, 'workspace.revision.promotion_failed', {
        revisionId,
        lineageId: lineage.id,
        error: message,
      });
      await this.lineages.update(lineage.id, {
        status: isGitMergeConflictFailure(message) ? WorkspaceLineageStatus.CONFLICTED : WorkspaceLineageStatus.PROMOTION_FAILED,
        promotionEligibleAt: null,
        promotionError: message,
        lastMeaningfulActivityAt: new Date(),
      });
      this.logger.warn(`revisionId="${revisionId}" promotion failed: ${message}`);
      return { promoted: false, revision: retained ?? revision, error: message };
    }
  }

  async cleanupLineage(lineageId: string): Promise<{ cleaned: boolean; reason?: string }> {
    this.logger.debug(`input=lineageId="${lineageId}"`);
    const lineage = await this.requireLineage(lineageId);
    const activeStatuses = In([TaskStatus.PENDING, TaskStatus.RUNNING]);
    const activeTasks = await this.tasks.count({
      where: lineage.workspaceBundleId
        ? [
            { workspaceBundleId: lineage.workspaceBundleId, status: activeStatuses },
            { workspaceLineageId: lineageId, status: activeStatuses },
          ]
        : { workspaceLineageId: lineageId, status: activeStatuses },
    });
    if (activeTasks > 0) return { cleaned: false, reason: `${activeTasks} task(s) still active in this lineage.` };
    const revisions = await this.revisions.findByLineageId(lineageId);
    const insideRetention = Boolean(lineage.retentionUntil && lineage.retentionUntil.getTime() > Date.now());
    const hasUnpromoted = revisions.some((revision) => revision.reviewStatus !== TaskRevisionReviewStatus.PROMOTED);
    if (![WorkspaceLineageStatus.ABANDONED, WorkspaceLineageStatus.PROMOTED].includes(lineage.status) && hasUnpromoted && insideRetention) {
      return { cleaned: false, reason: 'Unpromoted revisions are still inside the retention window.' };
    }

    const paths = new Set(revisions.map((revision) => revision.worktreePath).filter((path): path is string => Boolean(path)));
    if (lineage.activeWorktreePath) paths.add(lineage.activeWorktreePath);
    for (const path of paths) {
      const removed = await this.git.removeCleanWorktree(lineage.repositoryPath, path);
      if (!removed) return { cleaned: false, reason: `Worktree "${path}" is dirty and was preserved.` };
    }
    if (lineage.activeBranch) {
      await this.git.removeMergedTechnicalBranch(lineage.repositoryPath, lineage.activeBranch, lineage.destinationBranch);
    }
    await this.lineages.update(lineageId, { activeWorktreePath: null, activeBranch: null, activeSessionId: null, retentionUntil: null });
    this.logger.info('completed cleaned=true');
    return { cleaned: true };
  }

  async abandonLineage(lineageId: string): Promise<WorkspaceLineageEntity> {
    this.logger.debug(`input=lineageId="${lineageId}"`);
    const result = await this.lineages.update(lineageId, {
      status: WorkspaceLineageStatus.ABANDONED,
      abandonedAt: new Date(),
    });
    if (!result) throw new Error(`Workspace lineage ${lineageId} not found.`);
    if (this.sessions && result.activeSessionId) {
      await this.sessions.update(result.activeSessionId, {
        finalSha: result.continuationHeadSha,
        status: WorkspaceSessionStatus.ABANDONED,
        closedAt: new Date(),
      });
    }
    this.logger.debug('completed');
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

  private async prepareNew(task: TaskEntity): Promise<PreparedWorkspace> {
    const repositoryPath = task.context?.currentPath;
    if (!repositoryPath) throw new Error(`Task ${task.id} has no repository path.`);
    const canonicalRepositoryPath = await this.git.canonicalRepositoryPath(repositoryPath);
    const selectedRoot = task.workspaceRootId ? await this.workspaceRoots?.require(task.workspaceRootId) : null;
    if (selectedRoot && selectedRoot.repositoryPath !== canonicalRepositoryPath) {
      throw new Error(`Workspace root ${selectedRoot.id} does not belong to task repository ${canonicalRepositoryPath}.`);
    }
    if (selectedRoot?.projectId && task.projectId && selectedRoot.projectId !== task.projectId) {
      throw new Error(`Workspace root ${selectedRoot.id} does not belong to task project ${task.projectId}.`);
    }
    const destinationBranch = selectedRoot?.branch ?? task.worktreeBaseBranch?.trim() ?? (await this.git.currentBranch(canonicalRepositoryPath));
    if (!destinationBranch) throw new Error(`Task ${task.id} cannot create a lineage from a detached repository.`);
    const repositoryHeadSha = await this.git.resolveCommit(canonicalRepositoryPath, destinationBranch);
    const baseSha = selectedRoot?.headSha ?? (await this.git.createSafeCheckpoint(canonicalRepositoryPath, repositoryHeadSha));
    const root =
      selectedRoot ??
      (await this.workspaceRoots?.ensurePhysicalRoot({
        projectId: task.projectId ?? null,
        repositoryPath: canonicalRepositoryPath,
        branch: destinationBranch,
      }));
    const lineage = await this.lineages.create({
      projectId: task.projectId ?? null,
      repositoryPath: canonicalRepositoryPath,
      workspaceRootId: root?.id ?? null,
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

  async openWorkspaceSession(
    lineage: WorkspaceLineageEntity,
    worktreePath: string,
    branch: string,
    initialSha: string,
  ): Promise<WorkspaceSessionEntity | null> {
    if (!this.sessions) return null;
    return this.serializeSessionOpening(lineage.id, () => this.openWorkspaceSessionSerialized(lineage, worktreePath, branch, initialSha));
  }

  private async openWorkspaceSessionSerialized(
    lineage: WorkspaceLineageEntity,
    worktreePath: string,
    branch: string,
    initialSha: string,
  ): Promise<WorkspaceSessionEntity> {
    if (!this.sessions) throw new Error('Workspace session repository is unavailable.');
    const active = await this.sessions.findActiveByLineageId(lineage.id);
    if (active && active.worktreePath === worktreePath && active.branch === branch) return active;
    if (active) {
      await this.sessions.update(active.id, {
        finalSha: lineage.continuationHeadSha,
        status: WorkspaceSessionStatus.ABANDONED,
        closedAt: new Date(),
      });
    }
    const session = await this.sessions.create({
      lineageId: lineage.id,
      workspaceRootId: lineage.workspaceRootId ?? null,
      ordinal: await this.sessions.nextOrdinal(lineage.id),
      initialSha,
      worktreePath,
      branch,
      status: WorkspaceSessionStatus.ACTIVE,
      syncedRootSha: initialSha,
    });
    await this.lineages.update(lineage.id, { activeSessionId: session.id });
    return session;
  }

  private async serializeSessionOpening<T>(lineageId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.sessionQueues.get(lineageId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => current);
    this.sessionQueues.set(lineageId, tail);
    await previous.catch(() => undefined);
    try {
      return await operation();
    } finally {
      release();
      if (this.sessionQueues.get(lineageId) === tail) this.sessionQueues.delete(lineageId);
    }
  }

  private async closeIntegratedSession(lineage: WorkspaceLineageEntity, revision: TaskRevisionEntity, commitSha: string, promotedAt: Date): Promise<void> {
    if (!this.sessions || revision.headSha !== lineage.continuationHeadSha) return;
    const sessionId = revision.workspaceSessionId ?? lineage.activeSessionId;
    if (!sessionId) return;
    await this.sessions.update(sessionId, {
      finalSha: revision.headSha,
      integrationCommitSha: commitSha,
      status: WorkspaceSessionStatus.INTEGRATED,
      closedAt: promotedAt,
    });
    await this.lineages.update(lineage.id, { activeSessionId: null });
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
    if (task.workspaceBundleId || lineage.workspaceBundleId) {
      if (!task.workspaceBundleId || task.workspaceBundleId !== lineage.workspaceBundleId) {
        throw new Error(`Task ${task.id} cannot use lineage ${lineage.id} from a different workspace bundle.`);
      }
      return;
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
      workspaceSessionId?: string | null;
      parentRevisionId?: string | null;
      observedStartSha?: string | null;
      revisionSetId?: string | null;
      attempt?: number;
      kind?: TaskRevisionKind;
    },
    changedFiles: string[],
    patch: string,
    retentionUntil: Date,
    activityAt: Date,
    promotionEligibleAt: Date | null,
  ): Promise<TaskRevisionEntity> {
    if (!this.dataSource) throw new Error('Data source is required for transactional revision persistence.');
    try {
      return await this.dataSource.transaction(async (manager) => {
        const revisionRepository = manager.getRepository(TaskRevisionEntity);
        const existing = await revisionRepository.findOne({
          where: { taskId: input.task.id, executionAttemptId: input.executionAttemptId, lineageId: input.lineageId },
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
              attempt: input.attempt ?? (latest?.attempt ?? 0) + 1,
              executionAttemptId: input.executionAttemptId,
              revisionSetId: input.revisionSetId ?? null,
              lineageId: input.lineageId,
              workspaceRootId: (await manager.getRepository(WorkspaceLineageEntity).findOne({ where: { id: input.lineageId } }))?.workspaceRootId ?? null,
              workspaceSessionId: input.workspaceSessionId ?? null,
              parentRevisionId: input.parentRevisionId ?? null,
              observedStartSha: input.observedStartSha ?? input.baseSha,
              baseSha: input.baseSha,
              headSha: input.headSha,
              branch: input.branch,
              worktreePath: input.worktreePath,
              changedFiles,
              patch,
              kind: input.kind ?? TaskRevisionKind.AGENT_CHANGE,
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
          lastMeaningfulActivityAt: activityAt,
          promotionEligibleAt,
          promotionError: null,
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
      const existing = await this.revisions.findByExecutionAttempt(input.task.id, input.executionAttemptId, input.lineageId);
      if (!existing) throw error;
      this.assertRevisionAttemptMatches(existing, input);
      return this.dataSource.transaction(async (manager) => {
        await manager.getRepository(WorkspaceLineageEntity).update(input.lineageId, {
          continuationHeadSha: input.headSha,
          activeWorktreePath: input.worktreePath,
          activeBranch: input.branch,
          activeTaskId: null,
          retentionUntil,
          lastMeaningfulActivityAt: activityAt,
          promotionEligibleAt,
          promotionError: null,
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
      workspaceSessionId?: string | null;
      parentRevisionId?: string | null;
      observedStartSha?: string | null;
      revisionSetId?: string | null;
      attempt?: number;
      kind?: TaskRevisionKind;
    },
    changedFiles: string[],
    patch: string,
    retentionUntil: Date,
    activityAt: Date,
    promotionEligibleAt: Date | null,
  ): Promise<TaskRevisionEntity> {
    const existing = await this.revisions.findByExecutionAttempt(input.task.id, input.executionAttemptId, input.lineageId);
    let revision = existing;
    if (revision) {
      this.assertRevisionAttemptMatches(revision, input);
    } else {
      const latest = await this.revisions.findByTaskId(input.task.id);
      revision = await this.revisions.create({
        taskId: input.task.id,
        attempt: input.attempt ?? (latest?.attempt ?? 0) + 1,
        executionAttemptId: input.executionAttemptId,
        revisionSetId: input.revisionSetId ?? null,
        lineageId: input.lineageId,
        workspaceRootId: (await this.lineages.findById(input.lineageId))?.workspaceRootId ?? null,
        workspaceSessionId: input.workspaceSessionId ?? null,
        parentRevisionId: input.parentRevisionId ?? null,
        observedStartSha: input.observedStartSha ?? input.baseSha,
        baseSha: input.baseSha,
        headSha: input.headSha,
        branch: input.branch,
        worktreePath: input.worktreePath,
        changedFiles,
        patch,
        kind: input.kind ?? TaskRevisionKind.AGENT_CHANGE,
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
      lastMeaningfulActivityAt: activityAt,
      promotionEligibleAt,
      promotionError: null,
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
    commitSha: string,
    options?: { keepWorkspaceOpen?: boolean },
  ): Promise<TaskRevisionEntity | null> {
    const keepWorkspaceOpen = options?.keepWorkspaceOpen === true;
    if (!this.dataSource) {
      const promoted = await this.revisions.updateReview(revision.id, {
        reviewStatus: TaskRevisionReviewStatus.PROMOTED,
        promotedAt,
        promotionError: null,
        integrationCommitSha: commitSha,
      });
      await this.lineages.update(lineage.id, {
        promotedRevisionId: revision.id,
        promotedAt,
        promotionEligibleAt: null,
        promotionError: null,
        status: keepWorkspaceOpen
          ? WorkspaceLineageStatus.ACTIVE
          : revision.headSha === lineage.continuationHeadSha
            ? WorkspaceLineageStatus.PROMOTED
            : WorkspaceLineageStatus.ACTIVE,
      });
      if (!keepWorkspaceOpen) await this.closeIntegratedSession(lineage, revision, commitSha, promotedAt);
      return promoted;
    }
    return this.dataSource.transaction(async (manager) => {
      await manager.getRepository(TaskRevisionEntity).update(revision.id, {
        reviewStatus: TaskRevisionReviewStatus.PROMOTED,
        promotedAt,
        promotionError: null,
        integrationCommitSha: commitSha,
      });
      await manager.getRepository(WorkspaceLineageEntity).update(lineage.id, {
        promotedRevisionId: revision.id,
        promotedAt,
        promotionEligibleAt: null,
        promotionError: null,
        status: keepWorkspaceOpen
          ? WorkspaceLineageStatus.ACTIVE
          : revision.headSha === lineage.continuationHeadSha
            ? WorkspaceLineageStatus.PROMOTED
            : WorkspaceLineageStatus.ACTIVE,
      });
      if (!keepWorkspaceOpen && revision.headSha === lineage.continuationHeadSha && revision.workspaceSessionId) {
        await manager.getRepository(WorkspaceSessionEntity).update(revision.workspaceSessionId, {
          finalSha: revision.headSha,
          integrationCommitSha: commitSha,
          status: WorkspaceSessionStatus.INTEGRATED,
          closedAt: promotedAt,
        });
        await manager.getRepository(WorkspaceLineageEntity).update(lineage.id, { activeSessionId: null });
      }
      await this.persistIntegrationEvent(manager.getRepository(MessageEntity), lineage, revision, commitSha, promotedAt);
      return manager.getRepository(TaskRevisionEntity).findOne({ where: { id: revision.id } });
    });
  }

  private async ensureIntegrationEvent(lineage: WorkspaceLineageEntity, revision: TaskRevisionEntity, commitSha: string, promotedAt: Date): Promise<void> {
    if (!lineage.rootConversationId) return;
    if (!this.messages) return;
    try {
      await this.persistIntegrationEvent(this.messages, lineage, revision, commitSha, promotedAt);
    } catch (error) {
      this.logger.warn(`revisionId="${revision.id}" integration event persistence failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async persistIntegrationEvent(
    messages: Repository<MessageEntity>,
    lineage: WorkspaceLineageEntity,
    revision: TaskRevisionEntity,
    commitSha: string,
    promotedAt: Date,
  ): Promise<void> {
    if (!lineage.rootConversationId) return;
    const eventKey = `workspace-integration:${revision.id}`;
    const existing = await messages.find({ where: { conversationId: lineage.rootConversationId as UUID }, select: ['id', 'providerMetadata'] });
    if (existing.some((message) => message.providerMetadata?.semanticEventKey === eventKey)) return;
    await messages.save({
      role: MessageRole.SYSTEM,
      conversationId: lineage.rootConversationId,
      conversation: { id: lineage.rootConversationId },
      content: [
        {
          type: 'workspace-integration',
          title: 'Trabalho integrado',
          revisionId: revision.id,
          commitSha,
          checkpointSha: revision.baseSha,
          changedFiles: revision.changedFiles ?? [],
          promotedAt: promotedAt.toISOString(),
        },
      ],
      providerMetadata: { semanticEventKey: eventKey },
      contextExcluded: true,
      contextExclusionReason: 'semantic_workspace_event',
      contextExcludedAt: promotedAt,
      completedAt: promotedAt,
      persistedAt: promotedAt,
      lifecycleStatus: 'completed',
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

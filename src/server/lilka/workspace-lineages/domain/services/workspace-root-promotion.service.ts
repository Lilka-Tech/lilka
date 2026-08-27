import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { WorkspaceRootPromotionEntity } from '../entities/workspace-root-promotion.entity';
import { WorkspaceRootPromotionStatus, WorkspaceRootStatus, WorkspaceSyncStatus } from '../enums/workspace-lineage.enum';
import { TaskRevisionRepository } from '../repositories/task-revision.repository';
import { WorkspaceLineageRepository } from '../repositories/workspace-lineage.repository';
import { WorkspaceReconciliationRequestRepository } from '../repositories/workspace-reconciliation-request.repository';
import { WorkspaceRootRepository } from '../repositories/workspace-root.repository';
import { WorkspaceRootPromotionRepository } from '../repositories/workspace-root-promotion.repository';
import { WorkspaceSessionRepository } from '../repositories/workspace-session.repository';
import { WorkspaceGitConcurrentRefUpdateError, WorkspaceGitService } from './workspace-git.service';
import { WorkspaceRootService } from './workspace-root.service';
import { WorkspaceRootIntegrationCoordinatorService } from './workspace-root-integration-coordinator.service';

@Injectable()
export class WorkspaceRootPromotionService {
  constructor(
    private readonly promotions: WorkspaceRootPromotionRepository,
    private readonly roots: WorkspaceRootRepository,
    private readonly rootService: WorkspaceRootService,
    private readonly lineages: WorkspaceLineageRepository,
    private readonly sessions: WorkspaceSessionRepository,
    private readonly git: WorkspaceGitService,
    private readonly integration: WorkspaceRootIntegrationCoordinatorService,
    @InjectPinoLogger(WorkspaceRootPromotionService.name) private readonly logger: PinoLogger,
    @Optional() private readonly revisions?: TaskRevisionRepository,
    @Optional() private readonly reconciliationRequests?: WorkspaceReconciliationRequestRepository,
  ) {}

  list(rootId: string): Promise<WorkspaceRootPromotionEntity[]> {
    return this.promotions.findByRoot(rootId);
  }

  async sourceRoot(promotionId: string) {
    const promotion = await this.require(promotionId);
    return this.rootService.require(promotion.sourceRootId);
  }

  async promote(promotedRootId: string): Promise<WorkspaceRootPromotionEntity> {
    const feature = await this.rootService.require(promotedRootId);
    if (!feature.sourceRootId) throw new Error(`Workspace root ${feature.id} is not a feature root and has no promotion destination.`);
    const existing = await this.promotions.findOpenForFeature(feature.id);
    if (existing) return existing;
    const source = await this.rootService.require(feature.sourceRootId);
    await this.assertReady(feature.id, source.id);
    const currentSourceSha = await this.git.resolveCommit(source.repositoryPath, source.branch);
    const promotedHeadSha = await this.git.resolveCommit(feature.repositoryPath, feature.branch);
    if (await this.git.isAncestor(feature.repositoryPath, promotedHeadSha, currentSourceSha)) {
      return this.promotions.create({
        sourceRootId: source.id,
        promotedRootId: feature.id,
        expectedSourceHeadSha: currentSourceSha,
        promotedHeadSha,
        resultHeadSha: currentSourceSha,
        mergeCommitSha: currentSourceSha,
        status: WorkspaceRootPromotionStatus.COMPLETED,
        completedAt: new Date(),
        validationResult: 'Feature was already contained in the source root.',
      });
    }
    const promotion = await this.promotions.create({
      sourceRootId: source.id,
      promotedRootId: feature.id,
      expectedSourceHeadSha: currentSourceSha,
      promotedHeadSha,
      status: WorkspaceRootPromotionStatus.PENDING,
    });
    return this.execute(promotion.id);
  }

  async retry(promotionId: string): Promise<WorkspaceRootPromotionEntity> {
    const promotion = await this.require(promotionId);
    if (![WorkspaceRootPromotionStatus.CONFLICTED, WorkspaceRootPromotionStatus.FAILED].includes(promotion.status)) {
      throw new Error(`Promotion ${promotion.id} cannot be retried from ${promotion.status}.`);
    }
    const source = await this.rootService.require(promotion.sourceRootId);
    const feature = await this.rootService.require(promotion.promotedRootId);
    const expectedSourceHeadSha = await this.git.resolveCommit(source.repositoryPath, source.branch);
    const promotedHeadSha = await this.git.resolveCommit(feature.repositoryPath, feature.branch);
    await this.promotions.update(promotion.id, {
      expectedSourceHeadSha,
      promotedHeadSha,
      status: WorkspaceRootPromotionStatus.PENDING,
      conflictData: null,
      error: null,
      attempt: promotion.attempt + 1,
    });
    return this.execute(promotion.id);
  }

  /** Finalizes files resolved by a reconciliation agent or the Cowork conflict editor. */
  async completeResolution(
    promotionId: string,
    validationResult?: string,
    strategy?: 'prefer_integrated' | 'prefer_current',
  ): Promise<WorkspaceRootPromotionEntity> {
    const promotion = await this.require(promotionId);
    if (promotion.status !== WorkspaceRootPromotionStatus.CONFLICTED || !promotion.technicalWorktreePath) {
      throw new Error(`Promotion ${promotion.id} has no active technical conflict workspace.`);
    }
    const technicalWorktreePath = promotion.technicalWorktreePath;
    const source = await this.rootService.require(promotion.sourceRootId);
    const feature = await this.rootService.require(promotion.promotedRootId);
    return this.rootService.serializeMany([source.id, feature.id], async () => {
      await this.promotions.update(promotion.id, { status: WorkspaceRootPromotionStatus.VALIDATING, validationResult: validationResult ?? null });
      try {
        if (strategy) await this.git.resolveTechnicalPromotion(technicalWorktreePath, strategy);
        const mergeCommitSha = await this.git.commitTechnicalPromotion(technicalWorktreePath, source.branch, feature.branch);
        return this.commitResult(promotion.id, mergeCommitSha);
      } catch (error) {
        await this.promotions.update(promotion.id, {
          status: WorkspaceRootPromotionStatus.CONFLICTED,
          attempt: promotion.attempt + 1,
          error: this.message(error),
        });
        throw error;
      }
    });
  }

  async recover(): Promise<void> {
    for (const promotion of await this.promotions.findRecoverable()) {
      try {
        const source = await this.rootService.require(promotion.sourceRootId);
        const sourceHead = await this.git.resolveCommit(source.repositoryPath, source.branch);
        if (promotion.resultHeadSha && sourceHead === promotion.resultHeadSha) {
          await this.finish(promotion, sourceHead);
        } else {
          await this.execute(promotion.id);
        }
      } catch (error) {
        await this.promotions.update(promotion.id, { status: WorkspaceRootPromotionStatus.FAILED, error: this.message(error) });
      }
    }
  }

  private async execute(promotionId: string): Promise<WorkspaceRootPromotionEntity> {
    const promotion = await this.require(promotionId);
    const source = await this.rootService.require(promotion.sourceRootId);
    const feature = await this.rootService.require(promotion.promotedRootId);
    return this.rootService.serializeMany([source.id, feature.id], async () => {
      await this.assertReady(feature.id, source.id);
      const actualSourceHead = await this.git.resolveCommit(source.repositoryPath, source.branch);
      const actualFeatureHead = await this.git.resolveCommit(feature.repositoryPath, feature.branch);
      await this.promotions.update(promotion.id, {
        expectedSourceHeadSha: actualSourceHead,
        promotedHeadSha: actualFeatureHead,
        status: WorkspaceRootPromotionStatus.PREPARING,
        error: null,
      });
      let worktreePath = promotion.technicalWorktreePath;
      try {
        worktreePath = worktreePath ?? (await this.git.createTechnicalPromotionWorktree(source.repositoryPath, promotion.id, actualSourceHead));
        await this.promotions.update(promotion.id, { technicalWorktreePath: worktreePath, status: WorkspaceRootPromotionStatus.MERGING });
        await this.git.resetTechnicalPromotionWorktree(worktreePath, actualSourceHead);
        const merge = await this.git.mergeRootInTechnicalWorktree(worktreePath, actualFeatureHead);
        if (merge.conflicted) {
          await this.promotions.update(promotion.id, {
            status: WorkspaceRootPromotionStatus.CONFLICTED,
            attempt: promotion.attempt + 1,
            conflictData: {
              files: merge.files,
              sourceBranch: source.branch,
              promotedBranch: feature.branch,
              sourceHeadSha: actualSourceHead,
              promotedHeadSha: actualFeatureHead,
            },
            error: `Promotion conflicts in ${merge.files.join(', ')}`,
          });
          await this.enqueueConflictResolution(promotion.id, feature.id, worktreePath, actualSourceHead, {
            files: merge.files,
            sourceBranch: source.branch,
            promotedBranch: feature.branch,
            sourceHeadSha: actualSourceHead,
            promotedHeadSha: actualFeatureHead,
          });
          return this.require(promotion.id);
        }
        await this.promotions.update(promotion.id, { status: WorkspaceRootPromotionStatus.COMMITTING, validationResult: 'Git merge completed.' });
        const resultSha = await this.git.commitTechnicalPromotion(worktreePath, source.branch, feature.branch);
        return this.commitResult(promotion.id, resultSha);
      } catch (error) {
        const current = await this.require(promotion.id);
        if (current.status === WorkspaceRootPromotionStatus.CONFLICTED) return current;
        await this.promotions.update(promotion.id, { status: WorkspaceRootPromotionStatus.FAILED, error: this.message(error) });
        throw error;
      }
    });
  }

  private async commitResult(promotionId: string, resultSha: string): Promise<WorkspaceRootPromotionEntity> {
    const promotion = await this.require(promotionId);
    const source = await this.rootService.require(promotion.sourceRootId);
    const feature = await this.rootService.require(promotion.promotedRootId);
    await this.promotions.update(promotion.id, {
      resultHeadSha: resultSha,
      mergeCommitSha: resultSha,
      status: WorkspaceRootPromotionStatus.UPDATING_REF,
    });
    try {
      await this.git.updateRootRefAtomically(source.repositoryPath, source.branch, promotion.expectedSourceHeadSha, resultSha, source.worktreePath);
    } catch (error) {
      if (error instanceof WorkspaceGitConcurrentRefUpdateError) {
        await this.promotions.update(promotion.id, { status: WorkspaceRootPromotionStatus.FAILED, error: error.message });
      }
      throw error;
    }
    return this.finish(promotion, resultSha, feature);
  }

  private async finish(
    promotion: WorkspaceRootPromotionEntity,
    resultSha: string,
    knownFeature?: Awaited<ReturnType<WorkspaceRootService['require']>>,
  ): Promise<WorkspaceRootPromotionEntity> {
    const feature = knownFeature ?? (await this.rootService.require(promotion.promotedRootId));
    await this.roots.update(promotion.sourceRootId, { headSha: resultSha, status: WorkspaceRootStatus.ACTIVE, syncError: null });
    await this.roots.update(feature.id, { lastPromotedHeadSha: feature.headSha });
    await this.integration.synchronizeRoot(promotion.sourceRootId, resultSha);
    let cleanupPending = false;
    if (promotion.technicalWorktreePath) {
      try {
        await this.git.removeTechnicalPromotionWorktree(feature.repositoryPath, promotion.technicalWorktreePath, true);
      } catch (error) {
        cleanupPending = true;
        this.logger.warn(`promotionId="${promotion.id}" technical cleanup failed: ${this.message(error)}`);
      }
    }
    await this.promotions.update(promotion.id, {
      resultHeadSha: resultSha,
      mergeCommitSha: resultSha,
      technicalWorktreePath: cleanupPending ? promotion.technicalWorktreePath : null,
      status: cleanupPending ? WorkspaceRootPromotionStatus.CLEANUP_PENDING : WorkspaceRootPromotionStatus.COMPLETED,
      completedAt: new Date(),
      error: cleanupPending ? 'Logical promotion completed; technical worktree cleanup is pending.' : null,
    });
    return this.require(promotion.id);
  }

  private async assertReady(promotedRootId: string, sourceRootId: string): Promise<void> {
    for (const rootId of [promotedRootId, sourceRootId]) {
      const root = await this.rootService.require(rootId);
      if (root.status !== WorkspaceRootStatus.ACTIVE) throw new Error(`Workspace root ${root.branch} is ${root.status}.`);
      const lineages = await this.lineages.findByRootId(rootId);
      if (lineages.some((lineage) => lineage.activeTaskId)) throw new Error(`Workspace root ${root.branch} has active agents.`);
      const sessions = await this.sessions.findActiveByRootId(rootId);
      if (sessions.some((session) => session.syncStatus !== WorkspaceSyncStatus.SYNCED)) {
        throw new Error(`Workspace root ${root.branch} has pending or conflicted worktrees.`);
      }
      if (await this.git.hasUncommittedChanges(root.worktreePath)) throw new Error(`Workspace root ${root.branch} has external uncommitted changes.`);
    }
  }

  private async require(id: string): Promise<WorkspaceRootPromotionEntity> {
    const promotion = await this.promotions.findById(id);
    if (!promotion) throw new Error(`Workspace root promotion ${id} not found.`);
    return promotion;
  }

  private async enqueueConflictResolution(
    promotionId: string,
    featureRootId: string,
    technicalWorktreePath: string,
    rootHeadSha: string,
    conflictData: Record<string, unknown>,
  ): Promise<void> {
    if (!this.reconciliationRequests || !this.revisions) return;
    const candidates = await this.lineages.findByRootId(featureRootId);
    for (const lineage of [...candidates].reverse()) {
      if (!lineage.activeSessionId) continue;
      const revisions = await this.revisions.findByLineageId(lineage.id);
      const original = revisions.at(-1);
      if (!original || (await this.reconciliationRequests.findOpenForSession(lineage.activeSessionId))) continue;
      await this.reconciliationRequests.create({
        lineageId: lineage.id,
        sessionId: lineage.activeSessionId,
        ownerTaskId: original.taskId,
        rootHeadSha,
        promotionId,
        technicalWorktreePath,
        originalRevisionId: original.id,
        originalPatch: original.patch ?? null,
        conflictData,
        attempt: 1,
        status: 'pending',
      });
      return;
    }
  }

  private message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}

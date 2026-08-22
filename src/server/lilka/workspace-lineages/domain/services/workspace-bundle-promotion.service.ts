import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import type { TaskRevisionEntity } from '../entities/task-revision.entity';
import { isCompositeWorkspaceBundle } from '../entities/workspace-bundle.entity';
import {
  TaskRevisionReviewStatus,
  WorkspaceBundlePromotionMemberStatus,
  WorkspaceBundlePromotionStatus,
  WorkspaceBundleStatus,
} from '../enums/workspace-lineage.enum';
import { TaskRevisionRepository } from '../repositories/task-revision.repository';
import { WorkspaceBundleRepository } from '../repositories/workspace-bundle.repository';
import { WorkspaceBundlePromotionRepository } from '../repositories/workspace-bundle-promotion.repository';
import { WorkspaceLineageRepository } from '../repositories/workspace-lineage.repository';
import { COMPOSITE_WORKSPACE_FILES_REPOSITORY_ID, CompositeWorkspaceFilesService } from './composite-workspace-files.service';
import { CompositeWorkspaceProvisionerService } from './composite-workspace-provisioner.service';
import { WorkspaceLineageService } from './workspace-lineage.service';

@Injectable()
export class WorkspaceBundlePromotionService {
  constructor(
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
    private readonly promotions: WorkspaceBundlePromotionRepository,
    private readonly bundles: WorkspaceBundleRepository,
    private readonly lineages: WorkspaceLineageRepository,
    private readonly revisions: TaskRevisionRepository,
    private readonly workspaceLineages: WorkspaceLineageService,
    private readonly provisioner: CompositeWorkspaceProvisionerService,
    @Optional() private readonly workspaceFiles?: CompositeWorkspaceFilesService,
  ) {}

  async ensure(revisionSetId: string, workspaceBundleId: string, revisions: TaskRevisionEntity[]): Promise<void> {
    let promotion = await this.promotions.findByRevisionSetId(revisionSetId);
    if (!promotion) promotion = await this.promotions.create({ revisionSetId, workspaceBundleId, status: WorkspaceBundlePromotionStatus.PENDING });
    const existing = await this.promotions.findMembers(promotion.id);
    const existingLineages = new Set(existing.map((member) => member.lineageId));
    const missing = revisions
      .filter((revision) => !existingLineages.has(revision.lineageId))
      .map((revision) => ({ promotionId: promotion?.id, lineageId: revision.lineageId, revisionId: revision.id }));
    if (missing.length) await this.promotions.createMembers(missing);
  }

  async queryByTask(taskId: string) {
    const promotion = await this.promotions.findLatestByTaskId(taskId);
    if (!promotion) return null;
    const members = await this.promotions.findMembers(promotion.id);
    const details = await Promise.all(
      members.map(async (member) => {
        const lineage = await this.lineages.findById(member.lineageId);
        return {
          repositoryId: lineage?.repositoryId ?? member.lineageId,
          repositoryRelativePath: lineage?.repositoryRelativePath ?? '.',
          status: member.status === WorkspaceBundlePromotionMemberStatus.PROMOTED ? ('complete' as const) : member.status,
          error: member.error ?? null,
          promotedSha: member.promotedSha ?? null,
          completedAt: member.completedAt ?? null,
        };
      }),
    );
    const bundle = await (this.bundles as WorkspaceBundleRepository & { findById?: WorkspaceBundleRepository['findById'] }).findById?.(
      promotion.workspaceBundleId,
    );
    if (bundle?.activeCompositeRootPath) {
      details.unshift({
        repositoryId: COMPOSITE_WORKSPACE_FILES_REPOSITORY_ID,
        repositoryRelativePath: '.',
        status:
          promotion.status === WorkspaceBundlePromotionStatus.COMPLETE
            ? ('complete' as const)
            : /workspace files conflict/i.test(promotion.error ?? '')
              ? (WorkspaceBundlePromotionMemberStatus.CONFLICTED as const)
              : promotion.status === WorkspaceBundlePromotionStatus.RUNNING
                ? WorkspaceBundlePromotionMemberStatus.RUNNING
                : promotion.status === WorkspaceBundlePromotionStatus.FAILED
                  ? WorkspaceBundlePromotionMemberStatus.FAILED
                  : WorkspaceBundlePromotionMemberStatus.PENDING,
        error: /workspace files/i.test(promotion.error ?? '') ? (promotion.error ?? null) : null,
        promotedSha: null,
        completedAt: promotion.completedAt ?? null,
      });
    }
    const status = details.some((member) => member.status === WorkspaceBundlePromotionMemberStatus.CONFLICTED) ? ('conflicted' as const) : promotion.status;
    return {
      id: promotion.id,
      taskId,
      status,
      error: promotion.error ?? null,
      completedAt: promotion.completedAt ?? null,
      updatedAt: promotion.updatedAt,
      members: details,
    };
  }

  async reconcile(): Promise<{ attempted: number; complete: number }> {
    const promotions = await this.promotions.findNonTerminal();
    let complete = 0;
    for (const promotion of promotions) {
      const activeTasks = await this.tasks.count({
        where: { workspaceBundleId: promotion.workspaceBundleId, status: In([TaskStatus.PENDING, TaskStatus.RUNNING]) },
      });
      if (activeTasks) {
        await this.promotions.update(promotion.id, { status: WorkspaceBundlePromotionStatus.BLOCKED, error: `${activeTasks} task(s) still active.` });
        continue;
      }
      await this.promotions.update(promotion.id, { status: WorkspaceBundlePromotionStatus.RUNNING, error: null });
      const members = await this.promotions.findMembers(promotion.id);
      for (const member of members) {
        if (member.status === WorkspaceBundlePromotionMemberStatus.PROMOTED) continue;
        const [revision, lineage] = await Promise.all([this.revisions.findById(member.revisionId), this.lineages.findById(member.lineageId)]);
        if (!revision || !lineage) {
          await this.promotions.updateMember(member.id, { status: WorkspaceBundlePromotionMemberStatus.FAILED, error: 'Revision or lineage is unavailable.' });
          continue;
        }
        if (revision.reviewStatus === TaskRevisionReviewStatus.PROMOTED) {
          await this.promotions.updateMember(member.id, {
            status: WorkspaceBundlePromotionMemberStatus.PROMOTED,
            promotedSha: revision.headSha,
            completedAt: new Date(),
            error: null,
          });
          continue;
        }
        if (lineage.pendingFeedback) {
          await this.promotions.updateMember(member.id, { status: WorkspaceBundlePromotionMemberStatus.PENDING, error: 'Pending review feedback.' });
          continue;
        }
        if (!lineage.promotionEligibleAt || lineage.promotionEligibleAt.getTime() > Date.now()) {
          await this.promotions.updateMember(member.id, { status: WorkspaceBundlePromotionMemberStatus.PENDING, error: null });
          continue;
        }
        await this.promotions.updateMember(member.id, { status: WorkspaceBundlePromotionMemberStatus.RUNNING, error: null });
        const result = await this.workspaceLineages.promoteRevision(revision.id);
        await this.promotions.updateMember(
          member.id,
          result.promoted
            ? { status: WorkspaceBundlePromotionMemberStatus.PROMOTED, promotedSha: result.revision.headSha, completedAt: new Date(), error: null }
            : {
                status: /conflict/i.test(result.error ?? '') ? WorkspaceBundlePromotionMemberStatus.CONFLICTED : WorkspaceBundlePromotionMemberStatus.FAILED,
                error: result.error ?? 'Promotion failed.',
              },
        );
      }
      const refreshed = await this.promotions.findMembers(promotion.id);
      const promoted = refreshed.filter((member) => member.status === WorkspaceBundlePromotionMemberStatus.PROMOTED).length;
      const pending = refreshed.filter((member) => member.status === WorkspaceBundlePromotionMemberStatus.PENDING);
      const blocked = pending.some((member) => Boolean(member.error));
      const failures = refreshed.some((member) =>
        [WorkspaceBundlePromotionMemberStatus.CONFLICTED, WorkspaceBundlePromotionMemberStatus.FAILED].includes(member.status),
      );
      let status =
        promoted === refreshed.length
          ? WorkspaceBundlePromotionStatus.COMPLETE
          : blocked
            ? WorkspaceBundlePromotionStatus.BLOCKED
            : promoted > 0
              ? WorkspaceBundlePromotionStatus.PARTIAL
              : failures
                ? WorkspaceBundlePromotionStatus.FAILED
                : WorkspaceBundlePromotionStatus.PENDING;
      let promotionError: string | null = null;
      if (status === WorkspaceBundlePromotionStatus.COMPLETE) {
        const bundle = await (this.bundles as WorkspaceBundleRepository & { findById?: WorkspaceBundleRepository['findById'] }).findById?.(
          promotion.workspaceBundleId,
        );
        try {
          if (bundle?.activeCompositeRootPath && this.workspaceFiles && isCompositeWorkspaceBundle(bundle)) {
            await this.workspaceFiles.promote({ projectRoot: bundle.sourceRootPath, workspaceRoot: bundle.activeCompositeRootPath });
          }
        } catch (error) {
          status = WorkspaceBundlePromotionStatus.FAILED;
          promotionError = error instanceof Error ? error.message : String(error);
        }
      }
      await this.promotions.update(promotion.id, {
        status,
        error: promotionError,
        completedAt: status === WorkspaceBundlePromotionStatus.COMPLETE ? new Date() : null,
      });
      if (status === WorkspaceBundlePromotionStatus.COMPLETE) {
        complete += 1;
        for (const member of refreshed) await this.workspaceLineages.cleanupLineage(member.lineageId);
        const cleaned = await this.provisioner.cleanupBundle(promotion.workspaceBundleId);
        await this.bundles.update(promotion.workspaceBundleId, {
          status: WorkspaceBundleStatus.PROMOTED,
          retentionUntil: new Date(),
          ...(cleaned ? { activeCompositeRootPath: null } : {}),
        });
      }
    }
    return { attempted: promotions.length, complete };
  }
}

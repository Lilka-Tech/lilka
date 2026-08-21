import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { In, Repository } from 'typeorm';
import { WorkspaceLineageEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-lineage.entity';
import { WorkspaceLineageStatus } from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
import { ChangeScopeStatus } from '../../domain/enums/change-scope.enum';
import { ChangeScopeRepository } from '../../domain/repositories/change-scope.repository';

/** Temporary expand-and-contract bridge for promotions still completed by the legacy coordinator. */
@Injectable()
export class ChangeScopeReconciliationSeed implements OnApplicationBootstrap, OnApplicationShutdown {
  static readonly INTERVAL_MS = 30_000;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly scopes: ChangeScopeRepository,
    @InjectRepository(WorkspaceLineageEntity) private readonly lineages: Repository<WorkspaceLineageEntity>,
    @InjectPinoLogger(ChangeScopeReconciliationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.reconcile();
    this.timer = setInterval(() => void this.reconcile(), ChangeScopeReconciliationSeed.INTERVAL_MS);
    this.timer.unref?.();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async reconcile(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const scopes = await this.scopes.findWithLegacyLineage();
      const ids = scopes.flatMap((scope) => (scope.legacyLineageId ? [scope.legacyLineageId] : []));
      if (!ids.length) return 0;
      const lineages = await this.lineages.find({ where: { id: In(ids) } });
      const byId = new Map(lineages.map((lineage) => [lineage.id, lineage]));
      let changed = 0;
      for (const scope of scopes) {
        const lineage = scope.legacyLineageId ? byId.get(scope.legacyLineageId) : null;
        if (!lineage) continue;
        const status = toScopeStatus(lineage.status, lineage.pendingFeedback);
        const integrated = lineage.status === WorkspaceLineageStatus.PROMOTED;
        if (
          scope.status === status &&
          scope.pendingFeedback === lineage.pendingFeedback &&
          scope.statusReason === (lineage.promotionError ?? null) &&
          Boolean(scope.integratedAt) === integrated
        )
          continue;
        await this.scopes.update(scope.id, {
          status,
          pendingFeedback: lineage.pendingFeedback,
          statusReason: lineage.promotionError ?? null,
          integrationEligibleAt: lineage.promotionEligibleAt ?? null,
          integratedSnapshotId: integrated ? scope.latestSnapshotId : scope.integratedSnapshotId,
          integratedAt: integrated ? lineage.updatedAt : scope.integratedAt,
        });
        changed += 1;
      }
      return changed;
    } catch (error) {
      this.logger.warn(`change scope reconciliation failed: ${error instanceof Error ? error.message : String(error)}`);
      return 0;
    } finally {
      this.running = false;
    }
  }
}

function toScopeStatus(status: WorkspaceLineageStatus, pendingFeedback: boolean): ChangeScopeStatus {
  if (pendingFeedback) return ChangeScopeStatus.REVIEW_PENDING;
  if (status === WorkspaceLineageStatus.PROMOTED) return ChangeScopeStatus.INTEGRATED;
  if (status === WorkspaceLineageStatus.PROMOTING) return ChangeScopeStatus.INTEGRATING;
  if (status === WorkspaceLineageStatus.CONFLICTED) return ChangeScopeStatus.CONFLICTED;
  if (status === WorkspaceLineageStatus.PROMOTION_FAILED) return ChangeScopeStatus.FAILED;
  if (status === WorkspaceLineageStatus.ABANDONED) return ChangeScopeStatus.ABANDONED;
  return ChangeScopeStatus.QUIESCENT;
}

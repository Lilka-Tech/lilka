import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThanOrEqual, MoreThan, Repository } from 'typeorm';
import { WorkspaceBundleEntity } from '../entities/workspace-bundle.entity';
import { WorkspaceBundleStatus } from '../enums/workspace-lineage.enum';

const MEMBERSHIP_BACKOFF_BASE_MS = 1_000;
const MEMBERSHIP_BACKOFF_MAX_MS = 10 * 60_000;

@Injectable()
export class WorkspaceBundleRepository {
  constructor(@InjectRepository(WorkspaceBundleEntity) private readonly repository: Repository<WorkspaceBundleEntity>) {}

  create(input: Partial<WorkspaceBundleEntity>): Promise<WorkspaceBundleEntity> {
    return this.repository.save(this.repository.create(input));
  }

  findById(id: string): Promise<WorkspaceBundleEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByRootConversationId(rootConversationId: string): Promise<WorkspaceBundleEntity | null> {
    return this.repository.findOne({ where: { rootConversationId } });
  }

  findByRootTaskId(rootTaskId: string): Promise<WorkspaceBundleEntity | null> {
    return this.repository.findOne({ where: { rootTaskId } });
  }

  /** Only real composite bundles (schemaVersion > 0) that are not in membership-reconciliation backoff. */
  findReconcilable(): Promise<WorkspaceBundleEntity[]> {
    const base = { status: In([WorkspaceBundleStatus.ACTIVE, WorkspaceBundleStatus.DEGRADED]), schemaVersion: MoreThan(0) };
    return this.repository.find({
      where: [
        { ...base, membershipReconciliationBackoffUntil: IsNull() },
        { ...base, membershipReconciliationBackoffUntil: LessThanOrEqual(new Date()) },
      ],
      order: { updatedAt: 'ASC' },
    });
  }

  async update(id: string, input: Partial<WorkspaceBundleEntity>): Promise<WorkspaceBundleEntity | null> {
    await this.repository.update(id, input);
    return this.findById(id);
  }

  /** Exponential backoff (1s .. 10min) so a permanently broken bundle degrades instead of retrying every tick forever. */
  async recordReconciliationFailure(id: string, message: string): Promise<void> {
    const bundle = await this.findById(id);
    if (!bundle) return;
    const failureCount = (bundle.membershipReconciliationFailureCount ?? 0) + 1;
    const backoffMs = Math.min(MEMBERSHIP_BACKOFF_BASE_MS * 2 ** (failureCount - 1), MEMBERSHIP_BACKOFF_MAX_MS);
    await this.repository.update(id, {
      membershipReconciliationFailureCount: failureCount,
      membershipReconciliationBackoffUntil: new Date(Date.now() + backoffMs),
      preparationError: message,
    });
  }

  async recordReconciliationSuccess(id: string): Promise<void> {
    await this.repository.update(id, { membershipReconciliationFailureCount: 0, membershipReconciliationBackoffUntil: null });
  }
}

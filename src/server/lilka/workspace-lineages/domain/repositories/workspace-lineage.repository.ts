import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LessThanOrEqual, Repository } from 'typeorm';
import { WorkspaceLineageEntity } from '../entities/workspace-lineage.entity';
import { WorkspaceLineageStatus } from '../enums/workspace-lineage.enum';

@Injectable()
export class WorkspaceLineageRepository {
  constructor(
    @InjectPinoLogger(WorkspaceLineageRepository.name)
    private readonly logger: PinoLogger,
    @InjectRepository(WorkspaceLineageEntity)
    private readonly repository: Repository<WorkspaceLineageEntity>,
  ) {}

  async create(input: Partial<WorkspaceLineageEntity>): Promise<WorkspaceLineageEntity> {
    this.logger.debug(`input=${JSON.stringify({ rootTaskId: input.rootTaskId, repositoryPath: input.repositoryPath })}`);
    const result = await this.repository.save(this.repository.create(input));
    this.logger.debug(`completed lineageId="${result.id}"`);
    return result;
  }

  async findById(id: string): Promise<WorkspaceLineageEntity | null> {
    this.logger.debug(`input=lineageId="${id}"`);
    const result = await this.repository.findOne({ where: { id } });
    this.logger.debug(`completed found=${Boolean(result)}`);
    return result;
  }

  async findPromotionEligible(now: Date): Promise<WorkspaceLineageEntity[]> {
    return this.repository.find({
      where: {
        promotionEligibleAt: LessThanOrEqual(now),
        pendingFeedback: false,
        status: WorkspaceLineageStatus.ACTIVE,
      },
      order: { promotionEligibleAt: 'ASC' },
    });
  }

  async findRetentionExpired(now: Date): Promise<WorkspaceLineageEntity[]> {
    return this.repository.find({ where: { retentionUntil: LessThanOrEqual(now) }, order: { retentionUntil: 'ASC' } });
  }

  async findInterruptedPromotions(): Promise<WorkspaceLineageEntity[]> {
    return this.repository
      .createQueryBuilder('lineage')
      .where('lineage.status = :promoting', { promoting: WorkspaceLineageStatus.PROMOTING })
      .orWhere('(lineage.status = :failed AND lineage.promotionError LIKE :recoveryMarker)', {
        failed: WorkspaceLineageStatus.PROMOTION_FAILED,
        recoveryMarker: 'Git ref advanced; database reconciliation pending:%',
      })
      .orderBy('lineage.updatedAt', 'ASC')
      .getMany();
  }

  async findByRootConversationId(conversationId: string): Promise<WorkspaceLineageEntity | null> {
    return this.repository.findOne({ where: { rootConversationId: conversationId } });
  }

  async findByBundleId(workspaceBundleId: string): Promise<WorkspaceLineageEntity[]> {
    return this.repository.find({ where: { workspaceBundleId }, order: { repositoryRelativePath: 'ASC' } });
  }

  async findByRootId(workspaceRootId: string): Promise<WorkspaceLineageEntity[]> {
    return this.repository.find({ where: { workspaceRootId }, order: { createdAt: 'ASC' } });
  }

  async update(id: string, input: Partial<WorkspaceLineageEntity>): Promise<WorkspaceLineageEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ id, fields: Object.keys(input) })}`);
    await this.repository.update(id, input);
    const result = await this.findById(id);
    this.logger.debug('completed');
    return result;
  }

  async claimContinuation(id: string, taskId: string): Promise<boolean> {
    this.logger.debug(`input=${JSON.stringify({ id, taskId })}`);
    const result = await this.repository
      .createQueryBuilder()
      .update(WorkspaceLineageEntity)
      .set({ activeTaskId: taskId })
      .where('id = :id AND (activeTaskId IS NULL OR activeTaskId = :taskId)', { id, taskId })
      .execute();
    const claimed = (result.affected ?? 0) === 1;
    this.logger.debug(`completed claimed=${claimed}`);
    return claimed;
  }

  async releaseContinuation(id: string, taskId: string): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ id, taskId })}`);
    await this.repository
      .createQueryBuilder()
      .update(WorkspaceLineageEntity)
      .set({ activeTaskId: null })
      .where('id = :id AND activeTaskId = :taskId', { id, taskId })
      .execute();
    this.logger.debug('completed');
  }
}

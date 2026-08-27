import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { WorkspaceRootPromotionEntity } from '../entities/workspace-root-promotion.entity';
import { WorkspaceRootPromotionStatus } from '../enums/workspace-lineage.enum';

@Injectable()
export class WorkspaceRootPromotionRepository {
  constructor(@InjectRepository(WorkspaceRootPromotionEntity) private readonly repository: Repository<WorkspaceRootPromotionEntity>) {}

  create(input: Partial<WorkspaceRootPromotionEntity>): Promise<WorkspaceRootPromotionEntity> {
    return this.repository.save(this.repository.create(input));
  }

  findById(id: string): Promise<WorkspaceRootPromotionEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByRoot(rootId: string): Promise<WorkspaceRootPromotionEntity[]> {
    return this.repository
      .createQueryBuilder('promotion')
      .where('promotion.sourceRootId = :rootId OR promotion.promotedRootId = :rootId', { rootId })
      .orderBy('promotion.createdAt', 'DESC')
      .getMany();
  }

  findOpenForFeature(promotedRootId: string): Promise<WorkspaceRootPromotionEntity | null> {
    return this.repository.findOne({
      where: {
        promotedRootId,
        status: In([
          WorkspaceRootPromotionStatus.PENDING,
          WorkspaceRootPromotionStatus.PREPARING,
          WorkspaceRootPromotionStatus.MERGING,
          WorkspaceRootPromotionStatus.RECONCILING,
          WorkspaceRootPromotionStatus.VALIDATING,
          WorkspaceRootPromotionStatus.COMMITTING,
          WorkspaceRootPromotionStatus.UPDATING_REF,
          WorkspaceRootPromotionStatus.CONFLICTED,
          WorkspaceRootPromotionStatus.CLEANUP_PENDING,
        ]),
      },
      order: { createdAt: 'DESC' },
    });
  }

  findOpenForRoot(rootId: string): Promise<WorkspaceRootPromotionEntity | null> {
    return this.repository
      .createQueryBuilder('promotion')
      .where('(promotion.sourceRootId = :rootId OR promotion.promotedRootId = :rootId)', { rootId })
      .andWhere('promotion.status NOT IN (:...terminal)', {
        terminal: [WorkspaceRootPromotionStatus.COMPLETED, WorkspaceRootPromotionStatus.CANCELLED, WorkspaceRootPromotionStatus.FAILED],
      })
      .orderBy('promotion.createdAt', 'DESC')
      .getOne();
  }

  findRecoverable(): Promise<WorkspaceRootPromotionEntity[]> {
    return this.repository.find({
      where: {
        status: In([
          WorkspaceRootPromotionStatus.PENDING,
          WorkspaceRootPromotionStatus.PREPARING,
          WorkspaceRootPromotionStatus.MERGING,
          WorkspaceRootPromotionStatus.VALIDATING,
          WorkspaceRootPromotionStatus.COMMITTING,
          WorkspaceRootPromotionStatus.UPDATING_REF,
          WorkspaceRootPromotionStatus.CLEANUP_PENDING,
        ]),
      },
      order: { createdAt: 'ASC' },
    });
  }

  async update(id: string, input: Partial<WorkspaceRootPromotionEntity>): Promise<WorkspaceRootPromotionEntity | null> {
    const existing = await this.findById(id);
    if (!existing) return null;
    return this.repository.save(this.repository.merge(existing, input));
  }
}

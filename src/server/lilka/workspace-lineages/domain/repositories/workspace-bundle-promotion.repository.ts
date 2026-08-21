import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { TaskRevisionSetEntity } from '../entities/task-revision-set.entity';
import { WorkspaceBundlePromotionEntity } from '../entities/workspace-bundle-promotion.entity';
import { WorkspaceBundlePromotionMemberEntity } from '../entities/workspace-bundle-promotion-member.entity';
import { WorkspaceBundlePromotionStatus } from '../enums/workspace-lineage.enum';

@Injectable()
export class WorkspaceBundlePromotionRepository {
  constructor(
    @InjectRepository(WorkspaceBundlePromotionEntity) private readonly promotions: Repository<WorkspaceBundlePromotionEntity>,
    @InjectRepository(WorkspaceBundlePromotionMemberEntity) private readonly members: Repository<WorkspaceBundlePromotionMemberEntity>,
  ) {}

  create(input: Partial<WorkspaceBundlePromotionEntity>): Promise<WorkspaceBundlePromotionEntity> {
    return this.promotions.save(this.promotions.create(input));
  }

  createMembers(input: Array<Partial<WorkspaceBundlePromotionMemberEntity>>): Promise<WorkspaceBundlePromotionMemberEntity[]> {
    return this.members.save(this.members.create(input));
  }

  findById(id: string): Promise<WorkspaceBundlePromotionEntity | null> {
    return this.promotions.findOne({ where: { id } });
  }

  findByRevisionSetId(revisionSetId: string): Promise<WorkspaceBundlePromotionEntity | null> {
    return this.promotions.findOne({ where: { revisionSetId } });
  }

  findLatestByTaskId(taskId: string): Promise<WorkspaceBundlePromotionEntity | null> {
    return this.promotions
      .createQueryBuilder('promotion')
      .innerJoin(TaskRevisionSetEntity, 'revisionSet', 'revisionSet.id = promotion.revisionSetId')
      .where('revisionSet.taskId = :taskId', { taskId })
      .orderBy('revisionSet.attempt', 'DESC')
      .addOrderBy('promotion.createdAt', 'DESC')
      .getOne();
  }

  findMembers(promotionId: string): Promise<WorkspaceBundlePromotionMemberEntity[]> {
    return this.members.find({ where: { promotionId }, order: { createdAt: 'ASC' } });
  }

  findNonTerminal(): Promise<WorkspaceBundlePromotionEntity[]> {
    return this.promotions.find({ where: { status: Not(WorkspaceBundlePromotionStatus.COMPLETE) }, order: { createdAt: 'ASC' } });
  }

  async update(id: string, input: Partial<WorkspaceBundlePromotionEntity>): Promise<WorkspaceBundlePromotionEntity | null> {
    await this.promotions.update(id, input);
    return this.findById(id);
  }

  async updateMember(id: string, input: Partial<WorkspaceBundlePromotionMemberEntity>): Promise<WorkspaceBundlePromotionMemberEntity | null> {
    await this.members.update(id, input);
    return this.members.findOne({ where: { id } });
  }
}

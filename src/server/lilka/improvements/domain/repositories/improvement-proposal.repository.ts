import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';

export type ImprovementProposalCreateData = {
  targetType: ImprovementTargetType;
  targetId?: string | null;
  targetName?: string | null;
  projectId?: string | null;
  title: string;
  rationale?: string | null;
  proposedChange?: Record<string, unknown> | null;
  validationPlan?: string | null;
  riskAssessment?: string | null;
  metadata?: Record<string, unknown> | null;
  source?: string | null;
  idempotencyKey?: string | null;
  status?: ImprovementProposalStatus;
};

@Injectable()
export class ImprovementProposalRepository {
  constructor(
    @InjectRepository(ImprovementProposalEntity)
    private readonly repository: Repository<ImprovementProposalEntity>,
  ) {}

  async create(data: ImprovementProposalCreateData): Promise<ImprovementProposalEntity> {
    if (data.idempotencyKey) {
      const existing = await this.repository.findOne({ where: { idempotencyKey: data.idempotencyKey } });
      if (existing) return existing;
    }
    const entity = this.repository.create({
      ...data,
      status: data.status ?? ImprovementProposalStatus.PENDING,
    });
    try {
      return await this.repository.save(entity);
    } catch (error) {
      if (data.idempotencyKey) {
        const existing = await this.repository.findOne({ where: { idempotencyKey: data.idempotencyKey } });
        if (existing) return existing;
      }
      throw error;
    }
  }

  async findById(id: string): Promise<ImprovementProposalEntity | null> {
    const entity = await this.repository.findOne({ where: { id } });
    return entity;
  }

  async findAll(opts?: { status?: ImprovementProposalStatus; limit?: number }): Promise<ImprovementProposalEntity[]> {
    const limit = Math.max(1, Math.min(opts?.limit ?? 50, 200));
    const entities = await this.repository.find({
      ...(opts?.status ? { where: { status: opts.status } } : {}),
      order: { createdAt: 'DESC' },
      take: limit,
    });
    return entities;
  }

  async updateStatus(id: string, status: ImprovementProposalStatus, expectedStatus = ImprovementProposalStatus.PENDING): Promise<ImprovementProposalEntity> {
    const result = await this.repository.update({ id, status: expectedStatus }, { status });
    if (result.affected !== 1) throw new ConflictException(`Improvement proposal ${id} changed during review`);
    const updated = await this.findById(id);
    if (!updated) throw new Error(`Improvement proposal ${id} not found after update`);
    return updated;
  }
}

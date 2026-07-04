import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import type { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';

export type ImprovementProposalCreateData = {
  targetType: ImprovementTargetType;
  targetId?: string | null;
  targetName?: string | null;
  title: string;
  rationale?: string | null;
  proposedChange?: Record<string, unknown> | null;
  validationPlan?: string | null;
  riskAssessment?: string | null;
  metadata?: Record<string, unknown> | null;
  status?: ImprovementProposalStatus;
};

@Injectable()
export class ImprovementProposalRepository {
  constructor(
    @InjectRepository(ImprovementProposalEntity)
    private readonly repository: Repository<ImprovementProposalEntity>,
  ) {}

  create(data: ImprovementProposalCreateData): Promise<ImprovementProposalEntity> {
    const entity = this.repository.create({
      ...data,
      status: data.status ?? ImprovementProposalStatus.PENDING,
    });
    return this.repository.save(entity);
  }

  findById(id: string): Promise<ImprovementProposalEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  findAll(opts?: { status?: ImprovementProposalStatus; limit?: number }): Promise<ImprovementProposalEntity[]> {
    const limit = Math.max(1, Math.min(opts?.limit ?? 50, 200));
    return this.repository.find({
      ...(opts?.status ? { where: { status: opts.status } } : {}),
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }

  async updateStatus(id: string, status: ImprovementProposalStatus): Promise<ImprovementProposalEntity> {
    await this.repository.update(id, { status });
    const updated = await this.findById(id);
    if (!updated) throw new Error(`Improvement proposal ${id} not found after update`);
    return updated;
  }
}

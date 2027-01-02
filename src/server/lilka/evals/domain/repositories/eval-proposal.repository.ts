import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EvalProposalStatus } from '@/server/shared/enums/evals/eval-proposal-status.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { EvalProposalEntity } from '../entities/eval-proposal.entity';

export type EvalProposalCreateData = {
  targetType: EvalTargetType;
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
  suiteSlug?: string | null;
  latestEvalRunId?: string | null;
  status?: EvalProposalStatus;
};

@Injectable()
export class EvalProposalRepository {
  constructor(
    @InjectRepository(EvalProposalEntity)
    private readonly repository: Repository<EvalProposalEntity>,
  ) {}

  async create(data: EvalProposalCreateData): Promise<EvalProposalEntity> {
    if (data.idempotencyKey) {
      const existing = await this.repository.findOne({ where: { idempotencyKey: data.idempotencyKey } });
      if (existing) return existing;
    }
    const entity = this.repository.create({
      ...data,
      status: data.status ?? EvalProposalStatus.PENDING,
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

  async findById(id: string): Promise<EvalProposalEntity | null> {
    const entity = await this.repository.findOne({ where: { id } });
    return entity;
  }

  async findAll(opts?: { status?: EvalProposalStatus; limit?: number }): Promise<EvalProposalEntity[]> {
    const limit = Math.max(1, Math.min(opts?.limit ?? 50, 200));
    const entities = await this.repository.find({
      ...(opts?.status ? { where: { status: opts.status } } : {}),
      order: { createdAt: 'DESC' },
      take: limit,
    });
    return entities;
  }

  async updateStatus(id: string, status: EvalProposalStatus, expectedStatus = EvalProposalStatus.PENDING): Promise<EvalProposalEntity> {
    const result = await this.repository.update({ id, status: expectedStatus }, { status });
    if (result.affected !== 1) throw new ConflictException(`Eval proposal ${id} changed during review`);
    const updated = await this.findById(id);
    if (!updated) throw new Error(`Eval proposal ${id} not found after update`);
    return updated;
  }

  async attachEvalRun(id: string, evalRunId: string, suiteSlug?: string | null): Promise<void> {
    await this.repository.update(id, {
      latestEvalRunId: evalRunId,
      ...(suiteSlug !== undefined ? { suiteSlug } : {}),
    });
  }
}

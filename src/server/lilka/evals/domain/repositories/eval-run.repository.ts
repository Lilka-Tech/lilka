import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EvalRunStatus } from '@/server/shared/enums/evals/eval-run-status.enum';
import { EvalRunEntity } from '../entities/eval-run.entity';

@Injectable()
export class EvalRunRepository {
  constructor(
    @InjectRepository(EvalRunEntity)
    private readonly repository: Repository<EvalRunEntity>,
  ) {}

  create(data: Partial<EvalRunEntity>): Promise<EvalRunEntity> {
    const entity = this.repository.create(data);
    return this.repository.save(entity);
  }

  async update(id: string, patch: Partial<EvalRunEntity>): Promise<EvalRunEntity | null> {
    await this.repository.update(id, patch);
    return this.findById(id);
  }

  findById(id: string): Promise<EvalRunEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  findAll(filter?: { projectId?: string | null; suiteSlug?: string; proposalId?: string; limit?: number }): Promise<EvalRunEntity[]> {
    const where: Record<string, unknown> = {};
    if (filter?.projectId !== undefined) where.projectId = filter.projectId;
    if (filter?.suiteSlug) where.suiteSlug = filter.suiteSlug;
    if (filter?.proposalId) where.proposalId = filter.proposalId;
    return this.repository.find({
      where,
      order: { createdAt: 'DESC' },
      take: Math.max(1, Math.min(200, filter?.limit ?? 50)),
    });
  }

  async markStaleRunningAborted(): Promise<number> {
    const result = await this.repository.update(
      { status: EvalRunStatus.RUNNING },
      { status: EvalRunStatus.ABORTED, error: 'Server restarted while eval run was in progress', finishedAt: new Date() },
    );
    return result.affected ?? 0;
  }
}

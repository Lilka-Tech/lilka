import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EvalTrialEntity } from '../entities/eval-trial.entity';

@Injectable()
export class EvalTrialRepository {
  constructor(
    @InjectRepository(EvalTrialEntity)
    private readonly repository: Repository<EvalTrialEntity>,
  ) {}

  create(data: Partial<EvalTrialEntity>): Promise<EvalTrialEntity> {
    const entity = this.repository.create(data);
    return this.repository.save(entity);
  }

  async update(id: string, patch: Partial<EvalTrialEntity>): Promise<EvalTrialEntity | null> {
    await this.repository.update(id, patch as never);
    return this.findById(id);
  }

  findById(id: string): Promise<EvalTrialEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByRunId(runId: string): Promise<EvalTrialEntity[]> {
    return this.repository.find({
      where: { runId },
      order: { caseId: 'ASC', variant: 'ASC', trialIndex: 'ASC' },
    });
  }
}

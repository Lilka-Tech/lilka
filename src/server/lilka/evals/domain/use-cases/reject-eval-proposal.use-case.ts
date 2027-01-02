import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EvalProposalStatus } from '@/server/shared/enums/evals/eval-proposal-status.enum';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { EvalProposalEntity } from '../entities/eval-proposal.entity';
import { EvalProposalRepository } from '../repositories/eval-proposal.repository';
import { MemoryEngineProposalAuthorityService } from '../services/memory-engine-proposal-authority.service';
import { QueryEvalProposalByIdUseCase } from './query-eval-proposal-by-id.use-case';

@Injectable()
export class RejectEvalProposalUseCase {
  constructor(
    private readonly queryByIdUseCase: QueryEvalProposalByIdUseCase,
    private readonly repository: EvalProposalRepository,
    private readonly authority: MemoryEngineProposalAuthorityService,
    @Optional() @InjectDataSource() private readonly database?: DataSource,
  ) {}

  async execute(id: string): Promise<EvalProposalEntity> {
    return this.database ? serializeDataSourceWrite(this.database, () => this.rejectOnce(id)) : this.rejectOnce(id);
  }

  private async rejectOnce(id: string): Promise<EvalProposalEntity> {
    const proposal = await this.queryByIdUseCase.execute(id);
    await this.authority.assertReviewAllowed(proposal);
    if (proposal.status !== EvalProposalStatus.PENDING) {
      throw new BadRequestException(`Proposal ${id} is already ${proposal.status}`);
    }
    return this.repository.updateStatus(id, EvalProposalStatus.REJECTED);
  }
}

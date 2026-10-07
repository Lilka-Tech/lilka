import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '../repositories/improvement-proposal.repository';
import { MemoryEngineProposalAuthorityService } from '../services/memory-engine-proposal-authority.service';
import { QueryImprovementProposalByIdUseCase } from './query-improvement-proposal-by-id.use-case';

@Injectable()
export class RejectImprovementProposalUseCase {
  constructor(
    private readonly queryByIdUseCase: QueryImprovementProposalByIdUseCase,
    private readonly repository: ImprovementProposalRepository,
    private readonly authority: MemoryEngineProposalAuthorityService,
    @Optional() @InjectDataSource() private readonly database?: DataSource,
  ) {}

  async execute(id: string): Promise<ImprovementProposalEntity> {
    return this.database ? serializeDataSourceWrite(this.database, () => this.rejectOnce(id)) : this.rejectOnce(id);
  }

  private async rejectOnce(id: string): Promise<ImprovementProposalEntity> {
    const proposal = await this.queryByIdUseCase.execute(id);
    await this.authority.assertReviewAllowed(proposal);
    if (proposal.status !== ImprovementProposalStatus.PENDING) {
      throw new BadRequestException(`Proposal ${id} is already ${proposal.status}`);
    }
    return this.repository.updateStatus(id, ImprovementProposalStatus.REJECTED);
  }
}

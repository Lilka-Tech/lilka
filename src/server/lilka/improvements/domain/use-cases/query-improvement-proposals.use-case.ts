import { Injectable, Optional } from '@nestjs/common';
import type { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '../repositories/improvement-proposal.repository';
import { MemoryEngineProposalAuthorityService } from '../services/memory-engine-proposal-authority.service';

@Injectable()
export class QueryImprovementProposalsUseCase {
  constructor(
    private readonly repository: ImprovementProposalRepository,
    @Optional() private readonly engineAuthority?: MemoryEngineProposalAuthorityService,
  ) {}

  async execute(opts?: { status?: ImprovementProposalStatus; limit?: number }): Promise<ImprovementProposalEntity[]> {
    const rows = await this.repository.findAll(opts);
    if (!this.engineAuthority) return rows;
    const visible = await Promise.all(rows.map((row) => this.engineAuthority!.visible(row)));
    return rows.filter((_row, index) => visible[index]);
  }
}

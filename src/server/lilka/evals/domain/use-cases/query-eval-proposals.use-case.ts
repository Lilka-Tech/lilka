import { Injectable, Optional } from '@nestjs/common';
import type { EvalProposalStatus } from '@/server/shared/enums/evals/eval-proposal-status.enum';
import type { EvalProposalEntity } from '../entities/eval-proposal.entity';
import { EvalProposalRepository } from '../repositories/eval-proposal.repository';
import { MemoryEngineProposalAuthorityService } from '../services/memory-engine-proposal-authority.service';

@Injectable()
export class QueryEvalProposalsUseCase {
  constructor(
    private readonly repository: EvalProposalRepository,
    @Optional() private readonly engineAuthority?: MemoryEngineProposalAuthorityService,
  ) {}

  async execute(opts?: { status?: EvalProposalStatus; limit?: number }): Promise<EvalProposalEntity[]> {
    const rows = await this.repository.findAll(opts);
    if (!this.engineAuthority) return rows;
    const visible = await Promise.all(rows.map((row) => this.engineAuthority!.visible(row)));
    return rows.filter((_row, index) => visible[index]);
  }
}

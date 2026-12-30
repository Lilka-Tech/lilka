import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { EvalProposalEntity } from '../entities/eval-proposal.entity';
import { EvalProposalRepository } from '../repositories/eval-proposal.repository';
import { MemoryEngineProposalAuthorityService } from '../services/memory-engine-proposal-authority.service';

@Injectable()
export class QueryEvalProposalByIdUseCase {
  constructor(
    private readonly repository: EvalProposalRepository,
    @Optional() private readonly engineAuthority?: MemoryEngineProposalAuthorityService,
  ) {}

  async execute(id: string): Promise<EvalProposalEntity> {
    const proposal = await this.repository.findById(id);
    if (!proposal) throw new NotFoundException(`Eval proposal ${id} not found`);
    await this.engineAuthority?.assertAllowed(proposal);
    return proposal;
  }
}

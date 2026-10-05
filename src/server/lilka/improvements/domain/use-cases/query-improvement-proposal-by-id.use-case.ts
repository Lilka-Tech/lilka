import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '../repositories/improvement-proposal.repository';
import { MemoryEngineProposalAuthorityService } from '../services/memory-engine-proposal-authority.service';

@Injectable()
export class QueryImprovementProposalByIdUseCase {
  constructor(
    private readonly repository: ImprovementProposalRepository,
    @Optional() private readonly engineAuthority?: MemoryEngineProposalAuthorityService,
  ) {}

  async execute(id: string): Promise<ImprovementProposalEntity> {
    const proposal = await this.repository.findById(id);
    if (!proposal) throw new NotFoundException(`Improvement proposal ${id} not found`);
    await this.engineAuthority?.assertAllowed(proposal);
    return proposal;
  }
}

import { Injectable, NotFoundException } from '@nestjs/common';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '../repositories/improvement-proposal.repository';

@Injectable()
export class QueryImprovementProposalByIdUseCase {
  constructor(private readonly repository: ImprovementProposalRepository) {}

  async execute(id: string): Promise<ImprovementProposalEntity> {
    const proposal = await this.repository.findById(id);
    if (!proposal) throw new NotFoundException(`Improvement proposal ${id} not found`);
    return proposal;
  }
}

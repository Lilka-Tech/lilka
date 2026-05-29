import { Injectable, NotFoundException } from '@nestjs/common';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ImprovementRepository } from '../repositories/improvement.repository';

@Injectable()
export class RejectImprovementProposalUseCase {
  constructor(private readonly repository: ImprovementRepository) {}

  async execute(id: UUID) {
    const proposal = await this.repository.updateProposalStatus(id, ImprovementProposalStatus.REJECTED);
    if (!proposal) throw new NotFoundException(`Improvement proposal not found: ${id}`);
    return proposal;
  }
}

import { Injectable, NotFoundException } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';
import { ImprovementRepository } from '../repositories/improvement.repository';
import { ImprovementApplicationService } from '../services/improvement-application.service';

@Injectable()
export class ApplyImprovementProposalUseCase {
  constructor(
    private readonly repository: ImprovementRepository,
    private readonly applicationService: ImprovementApplicationService,
  ) {}

  async execute(id: UUID) {
    const proposal = await this.repository.findProposalById(id);
    if (!proposal) throw new NotFoundException(`Improvement proposal not found: ${id}`);
    return this.applicationService.apply(proposal, 'user');
  }
}

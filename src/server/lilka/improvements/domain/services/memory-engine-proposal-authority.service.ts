import { ForbiddenException, Injectable } from '@nestjs/common';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import type { ImprovementProposalCreateData } from '../repositories/improvement-proposal.repository';

@Injectable()
export class MemoryEngineProposalAuthorityService {
  constructor(private readonly access: MemoryEngineAccessService) {}

  async assertAllowed(proposal: ImprovementProposalCreateData, mutation = false): Promise<void> {
    if (proposal.targetType !== ImprovementTargetType.MEMORY_ENGINE) return;
    const owner = proposal.metadata?.engineOwner;
    if (!owner || typeof owner !== 'object') throw new ForbiddenException('Engine proposal has no verified owner');
    const value = owner as Record<string, unknown>;
    if ((value.type !== MemoryStoreScopeType.USER && value.type !== MemoryStoreScopeType.PROJECT) || typeof value.id !== 'string')
      throw new ForbiddenException('Invalid engine proposal owner');
    const target = await this.access.resolve(
      {
        scopeType: value.type,
        ...(value.type === MemoryStoreScopeType.USER ? { expectedPrincipal: value.id } : { projectId: value.id }),
      },
      mutation,
    );
    if (target.scope.id !== value.id || (value.type === MemoryStoreScopeType.PROJECT ? proposal.projectId !== value.id : !!proposal.projectId))
      throw new ForbiddenException('Engine proposal scope differs from its owner');
  }

  async visible(proposal: ImprovementProposalCreateData): Promise<boolean> {
    try {
      await this.assertAllowed(proposal);
      return true;
    } catch {
      return false;
    }
  }
}

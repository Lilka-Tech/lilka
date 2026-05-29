import { Injectable } from '@nestjs/common';
import { ImprovementPolicyMode } from '@/server/shared/enums/improvements/improvement-policy-mode.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ImprovementRepository } from '../repositories/improvement.repository';

@Injectable()
export class UpdateImprovementPolicyUseCase {
  constructor(private readonly repository: ImprovementRepository) {}

  execute(input: { scopeType: MemoryScopeType; scopeId?: UUID | null; mode: ImprovementPolicyMode; inactivityTimeoutMinutes?: number | null }) {
    return this.repository.upsertPolicy(input);
  }
}

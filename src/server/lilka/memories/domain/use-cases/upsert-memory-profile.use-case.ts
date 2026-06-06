import { Injectable } from '@nestjs/common';
import type { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryRepository } from '../repositories/memory.repository';

export type UpsertMemoryProfileInput = {
  scopeType: MemoryScopeType;
  scopeId?: string | null;
  content: string;
  active?: boolean;
  source?: string | null;
  updatedBy?: string | null;
};

@Injectable()
export class UpsertMemoryProfileUseCase {
  constructor(private readonly repository: MemoryRepository) {}

  execute(input: UpsertMemoryProfileInput) {
    return this.repository.upsertProfile({ ...input, scopeId: (input.scopeId ?? null) as UUID | null, active: input.active ?? true });
  }
}

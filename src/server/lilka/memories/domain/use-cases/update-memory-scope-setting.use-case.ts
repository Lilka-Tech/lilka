import { Injectable } from '@nestjs/common';
import type { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryRepository } from '../repositories/memory.repository';

export type UpdateMemoryScopeSettingInput = {
  scopeType: MemoryScopeType;
  scopeId?: string | null;
  memoryStrategyId?: string | null;
  enabled?: boolean;
  config?: Record<string, unknown> | null;
};

@Injectable()
export class UpdateMemoryScopeSettingUseCase {
  constructor(private readonly repository: MemoryRepository) {}

  execute(input: UpdateMemoryScopeSettingInput) {
    return this.repository.upsertScopeSetting({
      ...input,
      scopeId: (input.scopeId ?? null) as UUID | null,
      memoryStrategyId: (input.memoryStrategyId ?? null) as UUID | null,
      enabled: input.enabled ?? true,
    });
  }
}

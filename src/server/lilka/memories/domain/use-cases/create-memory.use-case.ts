import { Injectable } from '@nestjs/common';
import type { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryRepository } from '../repositories/memory.repository';

export type CreateMemoryInput = {
  scopeType: MemoryScopeType;
  scopeId?: string | null;
  memoryStrategyId?: string | null;
  title: string;
  content: string;
  tags?: string[] | null;
  metadata?: Record<string, unknown> | null;
  active?: boolean;
  source?: string | null;
};

@Injectable()
export class CreateMemoryUseCase {
  constructor(private readonly repository: MemoryRepository) {}

  execute(input: CreateMemoryInput) {
    return this.repository.createMemory({
      ...input,
      scopeId: (input.scopeId ?? null) as UUID | null,
      memoryStrategyId: (input.memoryStrategyId ?? null) as UUID | null | undefined,
      active: input.active ?? true,
    });
  }
}

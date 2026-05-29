import { Injectable, NotFoundException } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryRepository } from '../repositories/memory.repository';

@Injectable()
export class UpdateMemoryUseCase {
  constructor(private readonly repository: MemoryRepository) {}

  async execute(input: {
    id: UUID;
    memoryStrategyId?: UUID | null;
    title?: string;
    content?: string;
    tags?: string[] | null;
    metadata?: Record<string, unknown> | null;
    active?: boolean;
    source?: string | null;
  }) {
    const { id, ...data } = input;
    const memory = await this.repository.updateMemory(id, data);
    if (!memory) throw new NotFoundException(`Memory not found: ${id}`);
    return memory;
  }
}

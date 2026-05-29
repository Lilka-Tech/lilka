import { Injectable, NotFoundException } from '@nestjs/common';
import { MemoryStrategyRepository } from '../repositories/memory-strategy.repository';

export type UpdateMemoryStrategyInput = {
  id: string;
  name?: string;
  description?: string;
  enabled?: boolean;
  config?: Record<string, unknown> | null;
};

@Injectable()
export class UpdateMemoryStrategyUseCase {
  constructor(private readonly repository: MemoryStrategyRepository) {}

  async execute({ id, ...data }: UpdateMemoryStrategyInput) {
    const result = await this.repository.update(id, data);
    if (!result) throw new NotFoundException(`Memory strategy not found: ${id}`);
    return result;
  }
}

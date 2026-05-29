import { Injectable, NotFoundException } from '@nestjs/common';
import { MemoryStrategyRepository } from '../repositories/memory-strategy.repository';

@Injectable()
export class QueryMemoryStrategyByIdUseCase {
  constructor(private readonly repository: MemoryStrategyRepository) {}

  async execute(id: string) {
    const strategy = await this.repository.findById(id);
    if (!strategy) throw new NotFoundException(`Memory strategy not found: ${id}`);
    return strategy;
  }
}

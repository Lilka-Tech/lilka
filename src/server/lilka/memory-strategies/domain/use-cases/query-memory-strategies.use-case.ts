import { Injectable } from '@nestjs/common';
import { MemoryStrategyRepository } from '../repositories/memory-strategy.repository';

@Injectable()
export class QueryMemoryStrategiesUseCase {
  constructor(private readonly repository: MemoryStrategyRepository) {}

  execute() {
    return this.repository.findAll();
  }
}

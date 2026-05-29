import { Injectable } from '@nestjs/common';
import { MemoryRepository } from '../repositories/memory.repository';

@Injectable()
export class QueryMemoriesUseCase {
  constructor(private readonly repository: MemoryRepository) {}

  execute(input: Parameters<MemoryRepository['queryMemories']>[0]) {
    return this.repository.queryMemories(input);
  }
}

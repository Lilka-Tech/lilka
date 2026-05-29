import { Injectable } from '@nestjs/common';
import { MemoryRepository } from '../repositories/memory.repository';

@Injectable()
export class QueryMemoryScopeSettingsUseCase {
  constructor(private readonly repository: MemoryRepository) {}

  execute(input?: Parameters<MemoryRepository['queryScopeSettings']>[0]) {
    return this.repository.queryScopeSettings(input);
  }
}

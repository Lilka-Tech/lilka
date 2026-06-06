import { Injectable } from '@nestjs/common';
import { MemoryRepository } from '../repositories/memory.repository';

@Injectable()
export class QueryMemoryProfilesUseCase {
  constructor(private readonly repository: MemoryRepository) {}

  execute(input?: Parameters<MemoryRepository['queryProfiles']>[0]) {
    return this.repository.queryProfiles(input);
  }
}

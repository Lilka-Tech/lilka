import { Injectable } from '@nestjs/common';
import { type BuildMemoryContextInput, MemoryContextService } from '../services/memory-context.service';
import type { MemoryContextBundle } from '../services/memory-context.types';

@Injectable()
export class BuildMemoryContextUseCase {
  constructor(private readonly memoryContext: MemoryContextService) {}

  execute(input: BuildMemoryContextInput): Promise<MemoryContextBundle> {
    return this.memoryContext.build(input);
  }
}

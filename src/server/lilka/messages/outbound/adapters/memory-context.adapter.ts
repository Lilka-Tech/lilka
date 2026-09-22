import { Injectable } from '@nestjs/common';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import type { BuildMemoryContextUseCase } from '@/server/lilka/memories/domain/use-cases/build-memory-context.use-case';
import type { MemoryContextContract } from '../../domain/contracts/memory-context.contract';

@Injectable()
export class MemoryContextAdapter implements MemoryContextContract {
  constructor(private readonly buildMemoryContextUseCase: BuildMemoryContextUseCase) {}

  async buildContext(input: Parameters<MemoryContextContract['buildContext']>[0]): Promise<MemoryContextBundle> {
    input.abortSignal?.throwIfAborted();
    const context = await this.buildMemoryContextUseCase.execute(input);
    input.abortSignal?.throwIfAborted();
    return context;
  }
}

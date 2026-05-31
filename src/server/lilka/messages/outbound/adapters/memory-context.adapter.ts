import { Injectable } from '@nestjs/common';
import { BuildMemoryContextUseCase } from '@/server/lilka/memories/domain/use-cases/build-memory-context.use-case';
import { MemoryContextContract } from '../../domain/contracts/memory-context.contract';

@Injectable()
export class MemoryContextAdapter implements MemoryContextContract {
  constructor(private readonly buildMemoryContextUseCase: BuildMemoryContextUseCase) {}

  buildContext(input: Parameters<MemoryContextContract['buildContext']>[0]): Promise<string> {
    return this.buildMemoryContextUseCase.execute(input);
  }
}

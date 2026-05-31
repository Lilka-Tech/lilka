import { Injectable } from '@nestjs/common';
import { MemoryRepository } from '@/server/lilka/memories/domain/repositories/memory.repository';
import { CreateMemoryUseCase } from '@/server/lilka/memories/domain/use-cases/create-memory.use-case';
import { UpdateMemoryUseCase } from '@/server/lilka/memories/domain/use-cases/update-memory.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import {
  type CreateImprovementMemoryInput,
  type ImprovementMemoryTarget,
  MemoryImprovementTargetContract,
  type UpdateImprovementMemoryInput,
} from '../../domain/contracts/improvement-targets.contract';

@Injectable()
export class MemoryImprovementTargetAdapter implements MemoryImprovementTargetContract {
  constructor(
    private readonly memoryRepository: MemoryRepository,
    private readonly createMemoryUseCase: CreateMemoryUseCase,
    private readonly updateMemoryUseCase: UpdateMemoryUseCase,
  ) {}

  findById(id: UUID): Promise<ImprovementMemoryTarget | null> {
    return this.memoryRepository.findMemoryById(id);
  }

  create(input: CreateImprovementMemoryInput): Promise<ImprovementMemoryTarget> {
    return this.createMemoryUseCase.execute(input);
  }

  update(input: UpdateImprovementMemoryInput): Promise<ImprovementMemoryTarget> {
    return this.updateMemoryUseCase.execute(input);
  }
}

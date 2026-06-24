import { Injectable } from '@nestjs/common';
import type { PromptEntity } from '../entities/prompt.entity';
import { PromptRepository } from '../repositories/prompt.repository';

@Injectable()
export class QueryPromptsUseCase {
  constructor(private readonly promptRepository: PromptRepository) {}

  async execute(projectId: string): Promise<PromptEntity[]> {
    return this.promptRepository.findByProjectId(projectId);
  }
}

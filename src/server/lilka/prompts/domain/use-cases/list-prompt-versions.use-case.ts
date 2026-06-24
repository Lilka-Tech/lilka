import { Injectable } from '@nestjs/common';
import type { PromptVersionEntity } from '../entities/prompt-version.entity';
import { PromptVersionRepository } from '../repositories/prompt-version.repository';

@Injectable()
export class ListPromptVersionsUseCase {
  constructor(private readonly promptVersionRepository: PromptVersionRepository) {}

  async execute(promptId: string): Promise<PromptVersionEntity[]> {
    const versions = await this.promptVersionRepository.findByPromptId(promptId);
    return versions.sort((a, b) => b.version - a.version);
  }
}

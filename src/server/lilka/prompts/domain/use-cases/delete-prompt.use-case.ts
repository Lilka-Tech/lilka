import { Injectable } from '@nestjs/common';
import { PromptRepository } from '../repositories/prompt.repository';
import { PromptVersionRepository } from '../repositories/prompt-version.repository';

@Injectable()
export class DeletePromptUseCase {
  constructor(
    private readonly promptRepository: PromptRepository,
    private readonly promptVersionRepository: PromptVersionRepository,
  ) {}

  async execute(id: string): Promise<void> {
    await this.promptVersionRepository.deleteByPromptId(id);
    await this.promptRepository.delete(id);
  }
}

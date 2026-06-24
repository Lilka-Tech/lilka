import { Injectable } from '@nestjs/common';
import { PromptVersionRepository } from '@/server/lilka/prompts/domain/repositories/prompt-version.repository';
import { PromptContract } from '../../domain/contracts/prompt.contract';

@Injectable()
export class PromptAdapter implements PromptContract {
  constructor(private readonly promptVersionRepository: PromptVersionRepository) {}

  async getActivePromptContent(promptId: string): Promise<string | null> {
    const activeVersion = await this.promptVersionRepository.findActiveByPromptId(promptId);
    return activeVersion?.content ?? null;
  }
}

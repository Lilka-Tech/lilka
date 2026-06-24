import { Injectable } from '@nestjs/common';
import type { PromptVersionEntity } from '../entities/prompt-version.entity';
import { PromptVersionRepository } from '../repositories/prompt-version.repository';
import { ActivatePromptVersionUseCase } from './activate-prompt-version.use-case';

@Injectable()
export class CreatePromptVersionUseCase {
  constructor(
    private readonly promptVersionRepository: PromptVersionRepository,
    private readonly activatePromptVersionUseCase: ActivatePromptVersionUseCase,
  ) {}

  async execute(data: {
    promptId: string;
    content: string;
    variables?: { name: string; description?: string }[];
    isActive?: boolean;
  }): Promise<PromptVersionEntity> {
    const existingVersions = await this.promptVersionRepository.findByPromptId(data.promptId);
    const maxVersion = existingVersions.reduce((max, v) => Math.max(max, v.version), 0);
    const nextVersion = maxVersion + 1;

    const version = await this.promptVersionRepository.create({
      promptId: data.promptId,
      content: data.content,
      variables: data.variables ?? null,
      version: nextVersion,
      isActive: existingVersions.length === 0 ? true : (data.isActive ?? false),
    });

    if (data.isActive && existingVersions.length > 0) {
      await this.activatePromptVersionUseCase.execute(version.id);
      version.isActive = true;
    }

    return version;
  }
}

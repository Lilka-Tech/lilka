import { Injectable } from '@nestjs/common';
import type { PromptEntity } from '../entities/prompt.entity';
import { PromptRepository } from '../repositories/prompt.repository';
import { CreatePromptVersionUseCase } from './create-prompt-version.use-case';

@Injectable()
export class CreatePromptUseCase {
  constructor(
    private readonly promptRepository: PromptRepository,
    private readonly createPromptVersionUseCase: CreatePromptVersionUseCase,
  ) {}

  async execute(data: {
    name: string;
    description?: string;
    projectId: string;
    content: string;
    variables?: { name: string; description?: string }[];
  }): Promise<PromptEntity> {
    const prompt = await this.promptRepository.create({
      name: data.name,
      description: data.description,
      projectId: data.projectId,
    });

    await this.createPromptVersionUseCase.execute({
      promptId: prompt.id,
      content: data.content,
      variables: data.variables,
      isActive: true,
    });

    return prompt;
  }
}

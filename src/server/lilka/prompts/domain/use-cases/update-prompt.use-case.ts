import { Injectable } from '@nestjs/common';
import type { PromptEntity } from '../entities/prompt.entity';
import { PromptRepository } from '../repositories/prompt.repository';

@Injectable()
export class UpdatePromptUseCase {
  constructor(private readonly promptRepository: PromptRepository) {}

  async execute(id: string, data: { name?: string; description?: string }): Promise<PromptEntity> {
    return this.promptRepository.update(id, data);
  }
}

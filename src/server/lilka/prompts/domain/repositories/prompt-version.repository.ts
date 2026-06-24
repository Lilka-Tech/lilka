import { Injectable } from '@nestjs/common';
import type { PromptVersionEntity } from '../entities/prompt-version.entity';

@Injectable()
export abstract class PromptVersionRepository {
  abstract create(data: Partial<PromptVersionEntity>): Promise<PromptVersionEntity>;
  abstract findById(id: string): Promise<PromptVersionEntity | null>;
  abstract findByPromptId(promptId: string): Promise<PromptVersionEntity[]>;
  abstract findActiveByPromptId(promptId: string): Promise<PromptVersionEntity | null>;
  abstract update(id: string, data: Partial<PromptVersionEntity>): Promise<PromptVersionEntity>;
  abstract delete(id: string): Promise<void>;
  abstract deleteByPromptId(promptId: string): Promise<void>;
}

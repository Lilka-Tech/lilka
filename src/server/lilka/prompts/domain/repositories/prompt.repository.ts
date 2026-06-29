import { Injectable } from '@nestjs/common';
import type { PromptEntity } from '../entities/prompt.entity';

@Injectable()
export abstract class PromptRepository {
  abstract create(data: Partial<PromptEntity>): Promise<PromptEntity>;
  abstract findById(id: string): Promise<PromptEntity | null>;
  abstract findByProjectId(projectId: string): Promise<PromptEntity[]>;
  abstract update(id: string, data: Partial<PromptEntity>): Promise<PromptEntity>;
  abstract delete(id: string): Promise<void>;
}

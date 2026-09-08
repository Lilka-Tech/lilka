import { Injectable } from '@nestjs/common';
import type { SkillFileEntity } from '../entities/skill-file.entity';
import { SkillMutationService } from '../services/skill-mutation.service';
import type { SkillFileUpdateData } from '../types/skill.types';

export type { SkillFileUpdateData };
@Injectable()
export class UpdateSkillFileUseCase {
  constructor(private readonly mutations: SkillMutationService) {}
  async execute(data: SkillFileUpdateData): Promise<SkillFileEntity | null> {
    return await this.mutations.changeFile({ fileId: data.id, path: data.path, content: data.content });
  }
}

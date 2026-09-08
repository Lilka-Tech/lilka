import { Injectable } from '@nestjs/common';
import type { SkillFileEntity } from '../entities/skill-file.entity';
import { SkillMutationService } from '../services/skill-mutation.service';
import type { SkillFileCreateData } from '../types/skill.types';

export type { SkillFileCreateData };
@Injectable()
export class CreateSkillFileUseCase {
  constructor(private readonly mutations: SkillMutationService) {}
  async execute(data: SkillFileCreateData): Promise<SkillFileEntity> {
    return (await this.mutations.changeFile(data)) as SkillFileEntity;
  }
}

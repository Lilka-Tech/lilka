import { Injectable } from '@nestjs/common';
import { SkillMutationService } from '../services/skill-mutation.service';

@Injectable()
export class CloneSkillToProjectUseCase {
  constructor(private readonly mutations: SkillMutationService) {}

  execute(input: { sourceSkillId: string; targetProjectId: string; requestedName?: string }) {
    return this.mutations.cloneToProject(input);
  }
}

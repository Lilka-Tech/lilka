import { Injectable } from '@nestjs/common';
import { SkillMutationService } from '../services/skill-mutation.service';
@Injectable()
export class DeleteSkillFileUseCase {
  constructor(private readonly mutations: SkillMutationService) {}
  async execute(fileId: string): Promise<void> {
    await this.mutations.changeFile({ fileId, remove: true });
  }
}

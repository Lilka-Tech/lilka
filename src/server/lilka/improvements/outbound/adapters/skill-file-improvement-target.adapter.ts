import { Injectable } from '@nestjs/common';
import { SkillFileRepository } from '@/server/lilka/skills/domain/repositories/skill-file.repository';
import { UpdateSkillFileUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill-file.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { type ImprovementSkillFileTarget, SkillFileImprovementTargetContract } from '../../domain/contracts/improvement-targets.contract';

@Injectable()
export class SkillFileImprovementTargetAdapter implements SkillFileImprovementTargetContract {
  constructor(
    private readonly skillFileRepository: SkillFileRepository,
    private readonly updateSkillFileUseCase: UpdateSkillFileUseCase,
  ) {}

  findById(id: UUID): Promise<ImprovementSkillFileTarget | null> {
    return this.skillFileRepository.findById(id);
  }

  updateContent(id: UUID, content: string): Promise<ImprovementSkillFileTarget | null> {
    return this.updateSkillFileUseCase.execute({ id, content });
  }
}

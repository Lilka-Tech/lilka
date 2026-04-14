import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SkillRepositoryService } from '../repositories/skill.repository';
import { SkillFileSyncService } from '../services/skill-file-sync.service';
import { DeleteSkillUseCase } from './delete-skill.use-case';

@Injectable()
export class DeleteSkillWithFileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepositoryService,
    private readonly fileSyncService: SkillFileSyncService,
    private readonly deleteSkillUseCase: DeleteSkillUseCase,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info({ id }, 'Deleting skill with filesystem cleanup');
    const skill = await this.skillRepository.findById(id);
    if (!skill) return;
    await this.fileSyncService.removeSkillDirectory(skill.name);
    // delete() already emits 'skill.deleted' — avoid duplicate emission.
    await this.deleteSkillUseCase.execute(id);
  }
}

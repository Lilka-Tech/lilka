import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SkillFileRepositoryService } from '../repositories/skill-file.repository';
import { SkillFileSyncService } from '../services/skill-file-sync.service';

@Injectable()
export class DeleteSkillFileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillFileRepository: SkillFileRepositoryService,
    private readonly fileSyncService: SkillFileSyncService,
  ) {}

  async execute(fileId: string): Promise<void> {
    this.logger.info({ fileId }, 'Deleting skill file');
    const file = await this.skillFileRepository.findById(fileId);
    if (!file) return;
    const skillId = file.skill?.id;
    await this.skillFileRepository.delete(fileId);
    if (skillId) {
      await this.fileSyncService.syncPromptTemplateAndFilesystem(skillId);
    }
  }
}

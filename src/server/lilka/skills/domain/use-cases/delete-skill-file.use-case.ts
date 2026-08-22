import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillFileRepository } from '../repositories/skill-file.repository';
import { SkillFileSyncService } from '../services/skill-file-sync.service';

@Injectable()
export class DeleteSkillFileUseCase {
  constructor(
    @InjectPinoLogger(DeleteSkillFileUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillFileRepository: SkillFileRepository,
    private readonly fileSyncService: SkillFileSyncService,
  ) {}

  async execute(fileId: string): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ fileId })}`);
    try {
      const file = await this.skillFileRepository.findById(fileId);
      if (!file) {
        this.logger.warn(`error=File ${fileId} not found`);
        return;
      }
      const skillId = file.skill?.id;
      await this.skillFileRepository.delete(fileId);
      if (skillId) {
        await this.fileSyncService.syncPromptTemplateAndFilesystem(skillId);
      }
      this.logger.debug(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

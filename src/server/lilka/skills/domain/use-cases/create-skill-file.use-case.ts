import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { SkillFileEntity } from '../entities/skill-file.entity';
import { SkillFileRepository } from '../repositories/skill-file.repository';
import { SkillFileSyncService } from '../services/skill-file-sync.service';
import type { SkillFileCreateData } from '../types/skill.types';

export type { SkillFileCreateData };

@Injectable()
export class CreateSkillFileUseCase {
  constructor(
    @InjectPinoLogger(CreateSkillFileUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillFileRepository: SkillFileRepository,
    private readonly fileSyncService: SkillFileSyncService,
  ) {}

  async execute(data: SkillFileCreateData): Promise<SkillFileEntity> {
    this.logger.debug(`input=${JSON.stringify({ skillId: data.skillId, path: data.path })}`);
    try {
      this.fileSyncService.assertSafeRelativePath(data.path);
      const file = await this.skillFileRepository.create({
        path: data.path,
        content: data.content,
        skill: { id: data.skillId },
      });
      await this.fileSyncService.syncPromptTemplateAndFilesystem(data.skillId);
      this.logger.debug(`completed`);
      return file;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { SkillFileEntity } from '../entities/skill-file.entity';
import { SkillFileRepository } from '../repositories/skill-file.repository';
import { SkillFileSyncService } from '../services/skill-file-sync.service';
import type { SkillFileUpdateData } from '../types/skill.types';

export type { SkillFileUpdateData };

@Injectable()
export class UpdateSkillFileUseCase {
  constructor(
    @InjectPinoLogger(UpdateSkillFileUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillFileRepository: SkillFileRepository,
    private readonly fileSyncService: SkillFileSyncService,
  ) {}

  async execute(data: SkillFileUpdateData): Promise<SkillFileEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ id: data.id })}`);
    try {
      if (data.path) {
        this.fileSyncService.assertSafeRelativePath(data.path);
      }
      const existing = await this.skillFileRepository.findById(data.id);
      if (!existing) {
        this.logger.error(`error=File not found`);
        throw new Error('File not found');
      }

      const updated = await this.skillFileRepository.update(data.id, {
        ...(data.path && { path: data.path }),
        ...(data.content !== undefined && { content: data.content }),
      });

      if (existing.skill) {
        await this.fileSyncService.syncPromptTemplateAndFilesystem(existing.skill.id);
      }
      this.logger.debug(`completed`);
      return updated;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

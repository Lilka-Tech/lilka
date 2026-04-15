import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SkillFileEntity } from '../entities/skill-file.entity';
import { SkillFileRepositoryService } from '../repositories/skill-file.repository';
import { SkillFileSyncService } from '../services/skill-file-sync.service';
import type { SkillFileUpdateData } from '../types/skill.type';

export type { SkillFileUpdateData };

@Injectable()
export class UpdateSkillFileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillFileRepository: SkillFileRepositoryService,
    private readonly fileSyncService: SkillFileSyncService,
  ) {}

  async execute(data: SkillFileUpdateData): Promise<SkillFileEntity | null> {
    this.logger.info({ id: data.id }, 'Updating skill file');
    if (data.path) {
      this.fileSyncService.assertSafeRelativePath(data.path);
    }
    const existing = await this.skillFileRepository.findById(data.id);
    if (!existing) throw new Error('File not found');

    const updated = await this.skillFileRepository.update(data.id, {
      ...(data.path && { path: data.path }),
      ...(data.content !== undefined && { content: data.content }),
    });

    if (existing.skill) {
      await this.fileSyncService.syncPromptTemplateAndFilesystem(existing.skill.id);
    }
    return updated;
  }
}

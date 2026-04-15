import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SkillFileEntity } from '../entities/skill-file.entity';
import { SkillFileRepositoryService } from '../repositories/skill-file.repository';
import { SkillFileSyncService } from '../services/skill-file-sync.service';
import type { SkillFileCreateData } from '../types/skill.type';

export type { SkillFileCreateData };

@Injectable()
export class CreateSkillFileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillFileRepository: SkillFileRepositoryService,
    private readonly fileSyncService: SkillFileSyncService,
  ) {}

  async execute(data: SkillFileCreateData): Promise<SkillFileEntity> {
    this.logger.info({ skillId: data.skillId, path: data.path }, 'Creating skill file');
    this.fileSyncService.assertSafeRelativePath(data.path);
    const file = await this.skillFileRepository.create({
      path: data.path,
      content: data.content,
      skill: { id: data.skillId },
    });
    await this.fileSyncService.syncPromptTemplateAndFilesystem(data.skillId);
    return file;
  }
}

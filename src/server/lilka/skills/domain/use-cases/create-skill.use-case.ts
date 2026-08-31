import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';
import { SkillFileSyncService } from '../services/skill-file-sync.service';
import type { SkillCreateData } from '../types/skill.types';

export type { SkillCreateData };

@Injectable()
export class CreateSkillUseCase {
  constructor(
    @InjectPinoLogger(CreateSkillUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
    private readonly fileSyncService: SkillFileSyncService,
  ) {}

  async execute(data: SkillCreateData): Promise<Result<SkillEntity | null>> {
    this.logger.debug(`input=${JSON.stringify({ name: data.name })}`);
    const result = await ResultHelper.execute(async () => {
      const repoData = {
        name: data.name,
        description: data.description,
        promptTemplate: data.content ?? data.promptTemplate ?? `# ${data.name}\n\n${data.description}\n`,
        groupId: data.groupId,
        originProjectId: data.originProjectId ?? null,
        originCapabilityId: data.originCapabilityId ?? null,
      };
      const skill = await this.skillRepository.create(repoData);
      await this.fileSyncService.createDefaultFiles(skill);

      if (data.content || (data.files && data.files.length > 0)) {
        const filesToSync = data.files ? [...data.files] : [];
        if (data.content && !filesToSync.some((f) => f.path === 'SKILL.md')) {
          filesToSync.push({ path: 'SKILL.md', content: data.content });
        }

        if (filesToSync.length > 0) {
          await this.fileSyncService.syncFiles(skill.id, filesToSync);
        }
      }

      await this.fileSyncService.syncPromptTemplateAndFilesystem(skill.id);
      return await this.skillRepository.findById(skill.id);
    });
    if (result[1]) this.logger.warn(`error=${result[1].message}`);
    else this.logger.debug('completed');
    return result;
  }
}

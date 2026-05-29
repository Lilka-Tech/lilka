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
    this.logger.info(`input=${JSON.stringify({ name: data.name })}`);
    const result = await ResultHelper.execute(async () => {
      const repoData = {
        name: data.name,
        description: data.description,
        promptTemplate: data.promptTemplate ?? `# ${data.name}\n\n${data.description}\n`,
        groupId: data.groupId,
      };
      const skill = await this.skillRepository.create(repoData);
      await this.fileSyncService.createDefaultFiles(skill);

      const result = await this.skillRepository.findById(skill.id);

      return result;
    });
    this.logger.info(result[1] ? `error=${result[1].message}` : 'completed');
    return result;
  }
}

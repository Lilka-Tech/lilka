import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import type { SkillCreateData } from '../dtos/skill.dto';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';
import { SkillFileSyncService } from '../services/skill-file-sync.service';

export type { SkillCreateData };

@Injectable()
export class CreateSkillUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
    private readonly fileSyncService: SkillFileSyncService,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(data: SkillCreateData): Promise<Result<SkillEntity | null>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ name: data.name })}`, async () => {
      const repoData = {
        name: data.name,
        description: data.description,
        promptTemplate: data.promptTemplate ?? `# ${data.name}\n\n${data.description}\n`,
        groupId: data.groupId,
      };
      const skill = await this.skillRepository.create(repoData);
      await this.fileSyncService.createDefaultFiles(skill);

      const result = await this.skillRepository.findById(skill.id);
      this.eventPublisher.publish('skill.created', result);
      return result;
    });
  }
}

import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';
import { SkillFileSyncService } from '../services/skill-file-sync.service';
import type { SkillCreateData } from '../types/skill.type';

export type { SkillCreateData };

@Injectable()
export class CreateSkillUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
    private readonly fileSyncService: SkillFileSyncService,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(data: SkillCreateData): Promise<SkillEntity | null> {
    this.logger.info(`input=${JSON.stringify({ name: data.name })}`);
    try {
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
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepositoryService } from '../repositories/skill.repository';
import { SkillFileSyncService } from '../services/skill-file-sync.service';

export interface SkillCreateData {
  name: string;
  description: string;
  /** @deprecated Used only by SkillsRegistry migration. Will be removed with the column. */
  promptTemplate?: string;
  groupId?: string;
}

@Injectable()
export class CreateSkillUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepositoryService,
    private readonly fileSyncService: SkillFileSyncService,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(data: SkillCreateData): Promise<SkillEntity | null> {
    this.logger.info({ name: data.name }, 'Creating skill');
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
    this.logger.info({ id: skill.id }, 'Skill created');
    return result;
  }
}

import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepositoryService } from '../repositories/skill.repository';
import type { SkillUpdateData } from '../types/skill.type';

export type { SkillUpdateData };

@Injectable()
export class UpdateSkillUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepositoryService,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(data: SkillUpdateData): Promise<SkillEntity | null> {
    this.logger.info({ id: data.id }, 'Updating skill');
    const result = await this.skillRepository.update(data);
    this.eventPublisher.publish('skill.updated', result);
    this.logger.info({ id: data.id }, 'Skill updated');
    return result;
  }
}

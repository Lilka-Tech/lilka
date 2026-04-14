import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { DeleteResult } from 'typeorm';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { SkillRepositoryService } from '../repositories/skill.repository';

@Injectable()
export class DeleteSkillUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepositoryService,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(id: string): Promise<DeleteResult> {
    this.logger.info({ id }, 'Deleting skill');
    const result = await this.skillRepository.delete(id);
    this.eventPublisher.publish('skill.deleted', id);
    this.logger.info({ id }, 'Skill deleted');
    return result;
  }
}

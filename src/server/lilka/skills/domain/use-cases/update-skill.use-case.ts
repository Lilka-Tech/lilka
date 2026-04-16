import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';
import type { SkillUpdateData } from '../types/skill.type';

export type { SkillUpdateData };

@Injectable()
export class UpdateSkillUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(data: SkillUpdateData): Promise<SkillEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const result = await this.skillRepository.update(data);
      if (result) this.eventPublisher.publish('skill.updated', result);
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { DeleteResult } from 'typeorm';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { SkillRepository } from '../repositories/skill.repository';

@Injectable()
export class DeleteSkillUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(id: string): Promise<DeleteResult> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const result = await this.skillRepository.delete(id);
      this.eventPublisher.publish('skill.deleted', id);
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { CommandEntity } from '../entities/command.entity';
import { CommandRepository } from '../repositories/command.repository';
import type { CommandCreateData } from '../types/command.type';

export type { CommandCreateData };

@Injectable()
export class CreateCommandUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandRepository,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(data: CommandCreateData): Promise<CommandEntity> {
    this.logger.info(`input=${JSON.stringify({ name: data.name })}`);
    try {
      const payload: DeepPartial<CommandEntity> = {
        name: data.name,
        description: data.description,
        agent: { id: data.agentId },
        inputTemplate: data.inputTemplate,
      };

      const saved = await this.commandsRepository.create(payload);
      this.eventPublisher.publish('command.created', saved);
      this.logger.info(`completed`);
      return saved;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { CommandEntity } from '../entities/command.entity';
import { CommandsRepository } from '../repositories/commands.repository';

export interface CommandCreateData {
  name: string;
  description: string;
  agentId: string;
  inputTemplate?: string;
}

@Injectable()
export class CreateCommandUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly commandsRepository: CommandsRepository,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(data: CommandCreateData): Promise<CommandEntity> {
    this.logger.info({ name: data.name }, 'Creating command');
    const payload: DeepPartial<CommandEntity> = {
      name: data.name,
      description: data.description,
      agent: { id: data.agentId },
      inputTemplate: data.inputTemplate,
    };

    const saved = await this.commandsRepository.create(payload);
    this.eventPublisher.publish('command.created', saved);
    this.logger.info({ id: saved.id }, 'Command created');
    return saved;
  }
}

import { Injectable, Logger } from '@nestjs/common';
import { type DeepPartial } from 'typeorm';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { CommandEntity } from '../entities/command.entity';
import { CommandsRepository } from '../repositories/commands.repository';

export interface CommandCreateData {
  name: string;
  description: string;
  agentId: string;
  inputTemplate?: string;
}

export interface CommandUpdateData extends Partial<CommandCreateData> {
  id: string;
}

@Injectable()
export class CommandService {
  private readonly logger = new Logger(CommandService.name);

  constructor(
    private readonly commandsRepository: CommandsRepository,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async queryCommands(): Promise<CommandEntity[]> {
    this.logger.log('Fetching all commands');
    return this.commandsRepository.findAll();
  }

  async queryCommandById(id: string): Promise<CommandEntity | null> {
    this.logger.log(`Fetching command by id: ${id}`);
    return this.commandsRepository.findById(id);
  }

  async queryCommandsByAgent(agentId: string): Promise<CommandEntity[]> {
    this.logger.log(`Fetching commands for agent: ${agentId}`);
    return this.commandsRepository.findByAgentId(agentId);
  }

  async createCommand(data: CommandCreateData): Promise<CommandEntity> {
    this.logger.log(`Creating command: ${data.name}`);
    const payload: DeepPartial<CommandEntity> = {
      name: data.name,
      description: data.description,
      agent: { id: data.agentId },
      inputTemplate: data.inputTemplate,
    };

    const saved = await this.commandsRepository.create(payload);
    this.eventPublisher.publish('command.created', saved);
    this.logger.log(`Command created: ${saved.id}`);
    return saved;
  }

  async updateCommand(data: CommandUpdateData): Promise<CommandEntity | null> {
    const { id, ...payload } = data;
    await this.commandsRepository.update(id, payload as Partial<CommandEntity>);
    const result = await this.queryCommandById(id);
    if (result) this.eventPublisher.publish('command.updated', result);
    return result;
  }

  async deleteCommand(id: string): Promise<void> {
    await this.commandsRepository.delete(id);
    this.eventPublisher.publish('command.deleted', id);
  }
}

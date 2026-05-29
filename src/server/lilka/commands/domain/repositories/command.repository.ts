import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, In, type QueryDeepPartialEntity, Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { CommandEntity } from '../entities/command.entity';

@Injectable()
export class CommandRepository {
  private readonly commandRelations = ['agent'] as const;

  constructor(
    @InjectRepository(CommandEntity)
    private readonly repository: Repository<CommandEntity>,
    @InjectPinoLogger(CommandRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findAllCommands(): Promise<CommandEntity[]> {
    this.logger.info('Querying all commands');

    const commands = await this.repository.find({ relations: [...this.commandRelations] });

    this.logger.info(`Found ${commands.length} commands`);

    return commands;
  }

  async findCommandById(id: string): Promise<CommandEntity> {
    this.logger.info(`Querying command with id ${id}`);

    const command = await this.repository.findOne({
      where: { id: id as UUID },
      relations: [...this.commandRelations],
    });

    if (!command) {
      this.logger.info(`Command with id ${id} not found`);
      throw new NotFoundException(`Command with id ${id} not found`);
    }

    this.logger.info(`Command with id ${id} found`);

    return command;
  }

  async findCommandsByAgentId(agentId: string): Promise<CommandEntity[]> {
    this.logger.info(`Querying commands with agent id ${agentId}`);

    const commands = await this.repository.find({
      where: { agentId: agentId as UUID },
      relations: [...this.commandRelations],
    });

    this.logger.info(`Found ${commands.length} commands for agent id ${agentId}`);

    return commands;
  }

  async findCommandsByAgentNames(names: string[]): Promise<CommandEntity[]> {
    this.logger.info(`Querying commands with ${names.length} agent names`);

    if (names.length === 0) {
      this.logger.info('Found 0 commands for agent names');
      return [];
    }

    const commands = await this.repository.find({
      where: { agent: { name: In(names) } },
      relations: [...this.commandRelations],
    });

    this.logger.info(`Found ${commands.length} commands for agent names`);

    return commands;
  }

  async createCommand(data: DeepPartial<CommandEntity>): Promise<CommandEntity> {
    this.logger.info(`Creating command with name ${data.name}`);

    const command = await this.repository.save(this.repository.create(data));

    this.logger.info(`Command with id ${command.id} created`);

    return command;
  }

  async updateCommand(id: string, data: DeepPartial<CommandEntity>): Promise<CommandEntity> {
    this.logger.info(`Updating command with id ${id}`);

    await this.repository.update(id as UUID, data as QueryDeepPartialEntity<CommandEntity>);

    this.logger.info(`Command with id ${id} updated`);

    return await this.findCommandById(id);
  }

  async deleteCommand(id: string): Promise<CommandEntity> {
    this.logger.info(`Deleting command with id ${id}`);

    const command = await this.findCommandById(id);

    await this.repository.delete(id as UUID);

    this.logger.info(`Command with id ${id} deleted`);

    return command;
  }
}

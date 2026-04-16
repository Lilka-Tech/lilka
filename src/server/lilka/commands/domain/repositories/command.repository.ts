import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type DeepPartial, Repository } from 'typeorm';
import { CommandEntity } from '../entities/command.entity';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class CommandsRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(CommandEntity)
    private readonly repo: Repository<CommandEntity>,
  ) {
    this.logger.setContext(CommandsRepository.name);
  }

  async findAll(): Promise<CommandEntity[]> {
    this.logger.info('Fetching all commands from DB');
    return this.repo.find({ relations: ['agent'] });
  }

  async findById(id: string): Promise<CommandEntity | null> {
    this.logger.info(`Fetching command ${id} from DB`);
    return this.repo.findOne({ where: { id: id as string }, relations: ['agent'] });
  }

  async findByAgentId(agentId: string): Promise<CommandEntity[]> {
    this.logger.info(`Fetching commands for agent ${agentId} from DB`);
    return this.repo.find({ where: { agent: { id: agentId as string } } });
  }

  async create(data: DeepPartial<CommandEntity>): Promise<CommandEntity> {
    const entity = this.repo.create(data);
    return this.repo.save(entity);
  }

  async update(id: string, data: Partial<CommandEntity>): Promise<void> {
    await this.repo.update(id as string, data);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id as string);
  }
}

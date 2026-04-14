import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type DeepPartial, Repository } from 'typeorm';
import { CommandEntity } from '../entities/command.entity';

@Injectable()
export class CommandsRepository {
  private readonly logger = new Logger(CommandsRepository.name);

  constructor(
    @InjectRepository(CommandEntity)
    private readonly repo: Repository<CommandEntity>,
  ) {}

  async findAll(): Promise<CommandEntity[]> {
    this.logger.log('Fetching all commands from DB');
    return this.repo.find({ relations: ['agent'] });
  }

  async findById(id: string): Promise<CommandEntity | null> {
    this.logger.log(`Fetching command ${id} from DB`);
    return this.repo.findOne({ where: { id }, relations: ['agent'] });
  }

  async findByAgentId(agentId: string): Promise<CommandEntity[]> {
    this.logger.log(`Fetching commands for agent ${agentId} from DB`);
    return this.repo.find({ where: { agent: { id: agentId } } });
  }

  async create(data: DeepPartial<CommandEntity>): Promise<CommandEntity> {
    const entity = this.repo.create(data);
    return this.repo.save(entity);
  }

  async update(id: string, data: Partial<CommandEntity>): Promise<void> {
    await this.repo.update(id, data);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }
}

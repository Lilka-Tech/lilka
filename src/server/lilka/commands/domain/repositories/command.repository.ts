import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { type DeepPartial, In, Repository } from 'typeorm';
import { CommandEntity } from '../entities/command.entity';

@Injectable()
export class CommandRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(CommandEntity)
    private readonly repo: Repository<CommandEntity>,
  ) {}

  async findAll(): Promise<CommandEntity[]> {
    this.logger.info('input={}');
    const result = this.repo.find({ relations: ['agent'] });
    this.logger.info('completed');
    return result;
  }

  async findById(id: string): Promise<CommandEntity | null> {
    this.logger.info(`input=${id}`);
    const result = this.repo.findOne({ where: { id: id as string }, relations: ['agent'] });
    this.logger.info('completed');
    return result;
  }

  async findByAgentId(agentId: string): Promise<CommandEntity[]> {
    this.logger.info(`input=${agentId}`);
    const result = this.repo.find({ where: { agent: { id: agentId as string } } });
    this.logger.info('completed');
    return result;
  }

  async create(data: DeepPartial<CommandEntity>): Promise<CommandEntity> {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const entity = this.repo.create(data);
    const result = this.repo.save(entity);
    this.logger.info('completed');
    return result;
  }

  async update(id: string, data: Partial<CommandEntity>): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id, data })}`);
    // biome-ignore lint/suspicious/noExplicitAny: TypeORM QueryDeepPartialEntity type mismatch with Partial<Entity>
    await this.repo.update(id as string, data as any);
    this.logger.info('completed');
  }

  async delete(id: string): Promise<void> {
    this.logger.info(`input=${id}`);
    await this.repo.delete(id as string);
    this.logger.info('completed');
  }

  async findByAgentNames(names: string[]): Promise<CommandEntity[]> {
    this.logger.info(`input=${names.length} names`);
    if (names.length === 0) return [];
    const result = await this.repo.find({
      where: { agent: { name: In(names) } },
      relations: ['agent'],
    });
    this.logger.info(`completed`);
    return result;
  }
}

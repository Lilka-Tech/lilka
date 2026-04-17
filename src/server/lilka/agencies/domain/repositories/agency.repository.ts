import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgencyEntity } from '../entities/agency.entity';

@Injectable()
export class AgencyRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(AgencyEntity)
    private readonly repo: Repository<AgencyEntity>,
  ) {}

  async findAll(): Promise<AgencyEntity[]> {
    this.logger.info('input={}');
    const result = this.repo.find({ relations: ['steps', 'parentAgency'] });
    this.logger.info('completed');
    return result;
  }

  async findById(id: string): Promise<AgencyEntity | null> {
    this.logger.info(`input=${id}`);
    const result = this.repo.findOne({
      where: { id: id as string },
      relations: ['steps', 'steps.agent', 'steps.subAgency', 'parentAgency', 'childAgencies'],
    });
    this.logger.info('completed');
    return result;
  }

  async create(data: Partial<AgencyEntity>): Promise<AgencyEntity> {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const entity = this.repo.create(data);
    const result = this.repo.save(entity);
    this.logger.info('completed');
    return result;
  }

  async update(id: string, data: Partial<AgencyEntity>): Promise<void> {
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
}

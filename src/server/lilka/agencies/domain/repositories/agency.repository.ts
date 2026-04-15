import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgencyEntity } from '../entities/agency.entity';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class AgencyRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(AgencyEntity)
    private readonly repo: Repository<AgencyEntity>,
  ) {
    this.logger.setContext(AgencyRepository.name);
  }

  async findAll(): Promise<AgencyEntity[]> {
    this.logger.info('Fetching all agencies from DB');
    return this.repo.find({ relations: ['steps', 'parentAgency'] });
  }

  async findById(id: string): Promise<AgencyEntity | null> {
    this.logger.info(`Fetching agency ${id} from DB`);
    return this.repo.findOne({
      where: { id: id as string },
      relations: ['steps', 'steps.agent', 'steps.subAgency', 'parentAgency', 'childAgencies'],
    });
  }

  async create(data: Partial<AgencyEntity>): Promise<AgencyEntity> {
    this.logger.info('Creating agency in DB');
    const entity = this.repo.create(data);
    return this.repo.save(entity);
  }

  async update(id: string, data: Partial<AgencyEntity>): Promise<void> {
    await this.repo.update(id as string, data);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id as string);
  }
}

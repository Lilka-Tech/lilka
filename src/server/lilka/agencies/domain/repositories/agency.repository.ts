import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgencyEntity } from '../entities/agency.entity';

@Injectable()
export class AgencyRepository {
  private readonly logger = new Logger(AgencyRepository.name);

  constructor(
    @InjectRepository(AgencyEntity)
    private readonly repo: Repository<AgencyEntity>,
  ) {}

  async findAll(): Promise<AgencyEntity[]> {
    this.logger.log('Fetching all agencies from DB');
    return this.repo.find({ relations: ['steps', 'parentAgency'] });
  }

  async findById(id: string): Promise<AgencyEntity | null> {
    this.logger.log(`Fetching agency ${id} from DB`);
    return this.repo.findOne({
      where: { id },
      relations: ['steps', 'steps.agent', 'steps.subAgency', 'parentAgency', 'childAgencies'],
    });
  }

  async create(data: Partial<AgencyEntity>): Promise<AgencyEntity> {
    this.logger.log('Creating agency in DB');
    const entity = this.repo.create(data);
    return this.repo.save(entity);
  }

  async update(id: string, data: Partial<AgencyEntity>): Promise<void> {
    await this.repo.update(id, data);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }
}

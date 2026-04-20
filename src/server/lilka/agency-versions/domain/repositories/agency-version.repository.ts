import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgencyVersionEntity } from '../entities/agency-version.entity';

@Injectable()
export class AgencyVersionRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(AgencyVersionEntity)
    private readonly repo: Repository<AgencyVersionEntity>,
  ) {}

  async findByAgency(agencyId: string): Promise<AgencyVersionEntity[]> {
    this.logger.info(`input=${JSON.stringify({ agencyId })}`);
    const result = await this.repo.find({
      where: { agencyId },
      order: { createdAt: 'DESC' },
    });
    this.logger.info('completed');
    return result;
  }

  async findById(id: string): Promise<AgencyVersionEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    const result = await this.repo.findOne({ where: { id } });
    this.logger.info('completed');
    return result;
  }

  async create(data: Partial<AgencyVersionEntity>): Promise<AgencyVersionEntity> {
    this.logger.info(`input=${JSON.stringify({ agencyId: data.agencyId, versionLabel: data.versionLabel })}`);
    const entity = this.repo.create(data);
    const result = await this.repo.save(entity);
    this.logger.info('completed');
    return result;
  }
}

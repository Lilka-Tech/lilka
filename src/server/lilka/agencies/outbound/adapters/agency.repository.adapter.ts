import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial, In, QueryDeepPartialEntity, Repository } from 'typeorm';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyEntity } from '../../domain/entities/agency.entity';
import { AgencyRepository } from '../../domain/repositories/agency.repository';

@Injectable()
export class AgencyRepositoryAdapter implements AgencyRepository {
  constructor(
    @InjectRepository(AgencyEntity)
    private readonly repository: Repository<AgencyEntity>,
    @InjectPinoLogger(AgencyRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findAll(): Promise<AgencyEntity[]> {
    this.logger.info('Querying all agencies');

    const agencies = await this.repository.find({
      relations: ['parentAgency', 'childAgencies', 'steps'],
    });

    this.logger.info(`Found ${agencies.length} agencies`);

    return agencies;
  }

  async findByProjectId(projectId: UUID): Promise<AgencyEntity[]> {
    this.logger.info(`Querying agencies for project ${projectId}`);

    const agencies = await this.repository.find({
      where: { projectId },
      relations: ['parentAgency', 'childAgencies', 'steps'],
    });

    this.logger.info(`Found ${agencies.length} agencies for project ${projectId}`);

    return agencies;
  }

  async findById(id: UUID): Promise<AgencyEntity> {
    this.logger.info(`Querying agency with id ${id}`);

    const agency = await this.repository.findOne({
      where: { id },
      relations: ['parentAgency', 'childAgencies', 'steps', 'steps.agent', 'steps.subAgency', 'steps.parallelChildren', 'steps.parallelChildren.agent'],
    });

    if (!agency) {
      this.logger.error(`Agency with id ${id} not found`);
      throw new NotFoundException(`Agency with id ${id} not found`);
    }

    this.logger.info(`Agency with id ${id} found`);

    return agency;
  }

  async findAgenciesByIds(ids: UUID[]): Promise<AgencyEntity[]> {
    if (!ids || ids.length === 0) return [];

    this.logger.info(`Querying ${ids.length} agencies by ids`);

    const agencies = await this.repository.find({
      where: { id: In(ids) },
      relations: ['parentAgency', 'childAgencies', 'steps'],
    });

    this.logger.info(`Found ${agencies.length} agencies by ids`);

    return agencies;
  }

  async create(data: DeepPartial<AgencyEntity>): Promise<AgencyEntity> {
    this.logger.info(`Creating agency with data ${JSON.stringify(data)}`);
    const result = await runSerializedRepositoryWrite(this.repository, () => this.repository.save(data));
    this.logger.info(`Agency with id ${result.id} created`);
    return result;
  }

  async update(id: UUID, data: DeepPartial<AgencyEntity>): Promise<AgencyEntity> {
    this.logger.info(`Updating agency with id ${id} and data ${JSON.stringify(data)}`);
    await runSerializedRepositoryWrite(this.repository, () => this.repository.update(id, data as QueryDeepPartialEntity<AgencyEntity>));
    this.logger.info(`Agency with id ${id} updated`);
    return await this.findById(id);
  }

  async delete(id: UUID): Promise<AgencyEntity> {
    this.logger.info(`Deleting agency with id ${id}`);
    const agency = await this.findById(id);
    await runSerializedRepositoryWrite(this.repository, () => this.repository.delete(id));
    this.logger.info(`Agency with id ${id} deleted`);
    return agency;
  }
}

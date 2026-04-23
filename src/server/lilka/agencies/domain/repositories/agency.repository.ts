import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { StepLookupContract } from '../contracts/step-lookup.contract';
import type { AgencyStepView } from '../dtos/agency.dto';
import { AgencyEntity } from '../entities/agency.entity';

export type AgencyWithSteps = AgencyEntity & { steps: AgencyStepView[] };

@Injectable()
export class AgencyRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(AgencyEntity)
    private readonly repo: Repository<AgencyEntity>,
    private readonly stepLookup: StepLookupContract,
  ) {}

  private async hydrateSteps(agency: AgencyEntity, options: { deep: boolean }): Promise<AgencyWithSteps> {
    const steps = await this.stepLookup.findByAgencyId(agency.id, { deep: options.deep });
    return Object.assign(agency, { steps });
  }

  async findAll(): Promise<AgencyWithSteps[]> {
    this.logger.info('input={}');
    const agencies = await this.repo.find({ relations: ['parentAgency'] });
    if (agencies.length === 0) {
      this.logger.info('completed');
      return agencies.map((agency) => Object.assign(agency, { steps: [] as AgencyStepView[] }));
    }
    const bucket = await this.stepLookup.findByAgencyIds(agencies.map((a) => a.id));
    const result = agencies.map((agency) => Object.assign(agency, { steps: bucket.get(agency.id) ?? [] }));
    this.logger.info('completed');
    return result;
  }

  async findById(id: string): Promise<AgencyWithSteps | null> {
    this.logger.info(`input=${id}`);
    const agency = await this.repo.findOne({
      where: { id: id as string },
      relations: ['parentAgency', 'childAgencies'],
    });
    if (!agency) {
      this.logger.info('completed');
      return null;
    }
    const result = await this.hydrateSteps(agency, { deep: true });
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

  async findByIdBare(id: string): Promise<AgencyEntity | null> {
    this.logger.info(`input=${id}`);
    const result = await this.repo.findOne({ where: { id } });
    this.logger.info(`completed`);
    return result;
  }
}

import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';
import type { AgencyUpdateData } from '../types/agency.type';
import { QueryAgencyByIdUseCase } from './query-agency-by-id.use-case';

export type { AgencyUpdateData };

@Injectable()
export class UpdateAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {}

  async execute(data: AgencyUpdateData): Promise<AgencyEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const updateData = Object.fromEntries(Object.entries(data).filter(([k, v]) => v !== undefined && k !== 'id')) as Partial<AgencyEntity>;

      await this.agencyRepository.update(data.id, updateData);
      const result = await this.queryAgencyByIdUseCase.execute(data.id);
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

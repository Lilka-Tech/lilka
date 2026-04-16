import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class QueryAgenciesUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
  ) {}

  async execute(): Promise<AgencyEntity[]> {
    this.logger.info(`input=${JSON.stringify({})}`);
    try {
      const agencies = await this.agencyRepository.findAll();
      this.logger.info(`completed`);
      return agencies;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

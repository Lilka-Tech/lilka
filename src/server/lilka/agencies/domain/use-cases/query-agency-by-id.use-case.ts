import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyRepository, type AgencyWithSteps } from '../repositories/agency.repository';

@Injectable()
export class QueryAgencyByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
  ) {}

  async execute(id: string): Promise<AgencyWithSteps | null> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const agency = await this.agencyRepository.findById(id);
      this.logger.info(`completed`);
      return agency;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

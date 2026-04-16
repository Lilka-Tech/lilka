import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class DeleteAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      await this.agencyRepository.delete(id);
      this.logger.info(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

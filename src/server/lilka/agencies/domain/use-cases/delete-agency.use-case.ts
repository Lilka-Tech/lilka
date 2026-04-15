import { Injectable } from '@nestjs/common';
import { AgencyRepository } from '../repositories/agency.repository';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class DeleteAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
  ) {
    this.logger.setContext(DeleteAgencyUseCase.name);}

  async execute(id: string): Promise<void> {
    this.logger.info(`Deleting agency: ${id}`);
    await this.agencyRepository.delete(id);
    this.logger.info(`Agency ${id} deleted successfully`);
  }
}

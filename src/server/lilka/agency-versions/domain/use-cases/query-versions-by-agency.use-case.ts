import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyVersionEntity } from '../entities/agency-version.entity';
import { AgencyVersionRepository } from '../repositories/agency-version.repository';

@Injectable()
export class QueryVersionsByAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repository: AgencyVersionRepository,
  ) {}

  async execute(agencyId: string): Promise<AgencyVersionEntity[]> {
    this.logger.info(`input=${JSON.stringify({ agencyId })}`);
    try {
      const versions = await this.repository.findByAgency(agencyId);
      this.logger.info(`completed count=${versions.length}`);
      return versions;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

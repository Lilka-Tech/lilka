import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyVersionEntity } from '../entities/agency-version.entity';
import { AgencyVersionRepository } from '../repositories/agency-version.repository';

@Injectable()
export class QueryVersionByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repository: AgencyVersionRepository,
  ) {}

  async execute(id: string): Promise<AgencyVersionEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const version = await this.repository.findById(id);
      this.logger.info('completed');
      return version;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

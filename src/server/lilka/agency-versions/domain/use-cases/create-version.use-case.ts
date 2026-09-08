import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/application/repositories/agency-version.repository';
import { AgencyVersionEntity } from '../entities/agency-version.entity';

@Injectable()
export class CreateVersionUseCase {
  constructor(
    @InjectPinoLogger(CreateVersionUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: AgencyVersionRepository,
  ) {}

  async execute(data: DeepPartial<AgencyVersionEntity>): Promise<AgencyVersionEntity> {
    this.logger.info(`Creating version for agency ${data.agencyId}`);

    const result = await this.repository.saveVersion(data);

    this.logger.info(`Created version for agency ${data.agencyId}: ${JSON.stringify(result, null, 2)}`);

    return result;
  }
}

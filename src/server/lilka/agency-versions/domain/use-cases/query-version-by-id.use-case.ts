import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyVersionEntity } from '../entities/agency-version.entity';
import { AgencyVersionRepository } from '../repositories/agency-version.repository';

@Injectable()
export class QueryVersionByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryVersionByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: AgencyVersionRepository,
  ) {}

  async execute(id: UUID): Promise<AgencyVersionEntity> {
    this.logger.info(`Querying version for agency ${id}`);

    const version = await this.repository.findVersionById(id);

    this.logger.info(`Querying version for agency ${id}: ${JSON.stringify(version, null, 2)}`);

    return version;
  }
}

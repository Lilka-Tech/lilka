import type { UUID } from "node:crypto";
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyRepository } from '../repositories/agency.repository';
import { AgencyEntity } from '../entities/agency.entity';

@Injectable()
export class DeleteAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
  ) {}

  async execute(id: UUID): Promise<AgencyEntity> {
    this.logger.info(`Deleting agency with id ${id}`);

    const deleted = await this.agencyRepository.delete(id);

    this.logger.info(`Agency with id ${id} deleted`);

    return deleted;
  }
}

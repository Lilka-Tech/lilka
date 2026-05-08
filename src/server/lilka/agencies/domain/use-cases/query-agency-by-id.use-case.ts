import type { UUID } from "node:crypto";
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyRepository } from '../repositories/agency.repository';
import { AgencyEntity } from "../entities/agency.entity";

@Injectable()
export class QueryAgencyByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
  ) {}

  async execute(id: UUID): Promise<AgencyEntity> {
    this.logger.info(`Querying agency with id ${id}`);

    const agency = await this.agencyRepository.findById(id);

    this.logger.info(`Agency with id ${id} found`);

    return agency;
  }
}

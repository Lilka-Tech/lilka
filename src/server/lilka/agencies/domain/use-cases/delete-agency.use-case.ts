import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class DeleteAgencyUseCase {
  constructor(
    @InjectPinoLogger(DeleteAgencyUseCase.name)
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

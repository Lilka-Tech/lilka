import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectAgencyLinkContract } from '../contracts/project-agency-link.contract';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class DeleteAgencyUseCase {
  constructor(
    @InjectPinoLogger(DeleteAgencyUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    @Optional()
    @Inject(ProjectAgencyLinkContract)
    private readonly projectAgencyLinkContract?: ProjectAgencyLinkContract,
  ) {}

  async execute(id: UUID): Promise<AgencyEntity> {
    this.logger.info(`Deleting agency with id ${id}`);

    await this.projectAgencyLinkContract?.unlinkAgencyFromAllProjects(id);

    const deleted = await this.agencyRepository.delete(id);

    this.logger.info(`Agency with id ${id} deleted`);

    return deleted;
  }
}

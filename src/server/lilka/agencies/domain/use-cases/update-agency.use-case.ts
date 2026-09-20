import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource, DeepPartial } from 'typeorm';
import { assertUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { AgencyGraphTopologyService } from '@/server/lilka/steps/domain/services/agency-graph-topology.service';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyVersionContract } from '../contracts/agency-version.contract';
import type { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class UpdateAgencyUseCase {
  constructor(
    @InjectPinoLogger(UpdateAgencyUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly agencyVersionContract: AgencyVersionContract,
    private readonly graphTopology: AgencyGraphTopologyService,
    @Optional() @InjectDataSource() private readonly database?: DataSource,
  ) {}

  async execute(id: UUID, data: DeepPartial<AgencyEntity>): Promise<AgencyEntity> {
    return this.database ? serializeDataSourceWrite(this.database, () => this.executeCoordinated(id, data)) : this.executeCoordinated(id, data);
  }

  private async executeCoordinated(id: UUID, data: DeepPartial<AgencyEntity>): Promise<AgencyEntity> {
    this.logger.info(`Updating agency with id ${id} and data ${JSON.stringify(data)}`);
    let agencyData = data;

    if (data.entryStepId) {
      const current = await this.agencyRepository.findById(id);
      this.graphTopology.assertEntryReference(current, data.entryStepId as string);
    }

    if (data.name !== undefined) {
      const current = await this.agencyRepository.findById(id);
      const agencies = current.projectId ? await this.agencyRepository.findByProjectId(current.projectId as UUID) : await this.agencyRepository.findAll();
      assertUniqueResourceName(
        'Agency',
        data.name,
        agencies.filter((agency) => agency.projectId === (current.projectId ?? null)),
        id,
      );
      agencyData = { ...data, name: data.name.trim() };
    }

    const agency = await this.agencyRepository.update(id, agencyData);

    await this.agencyVersionContract.updateVersion(agency);

    this.logger.info(`Agency with id ${id} updated`);

    return agency;
  }
}

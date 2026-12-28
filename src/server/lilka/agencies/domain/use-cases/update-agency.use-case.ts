import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource, DeepPartial } from 'typeorm';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { AgencyGraphTopologyService } from '@/server/lilka/steps/domain/services/agency-graph-topology.service';
import { assertUniqueResourceName } from '@/server/shared/domain/resource-name-uniqueness';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import type { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class UpdateAgencyUseCase {
  constructor(
    @InjectPinoLogger(UpdateAgencyUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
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

    if (data.continuousLoop === true && this.database) {
      const steps = agency.steps ?? [];
      const finalIds = new Set<string>(steps.filter((step) => step.stepKind === 'final').map((step) => step.id));
      if (finalIds.size > 0) {
        const stepRepo = this.database.getRepository(StepEntity);
        for (const step of steps) {
          const next = step.allowedNextStepIds ?? [];
          if (!next.some((targetId) => finalIds.has(targetId))) continue;
          await stepRepo.update(step.id, { allowedNextStepIds: next.filter((targetId) => !finalIds.has(targetId)) });
        }
      }
    }

    this.logger.info(`Agency with id ${id} updated`);

    return agency;
  }
}

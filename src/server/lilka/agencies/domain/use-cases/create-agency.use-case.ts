import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource, DeepPartial } from 'typeorm';
import { existingDefaultProjectId } from '@/server/lilka/shared/domain/default-project-ownership';
import { assertUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyVersionContract } from '../contracts/agency-version.contract';
import { ProjectAgencyLinkContract } from '../contracts/project-agency-link.contract';
import type { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class CreateAgencyUseCase {
  constructor(
    @InjectPinoLogger(CreateAgencyUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly agencyVersionContract: AgencyVersionContract,
    private readonly agencyFinalStepService: AgencyFinalStepService,
    @Optional()
    @Inject(ProjectAgencyLinkContract)
    private readonly projectAgencyLinkContract?: ProjectAgencyLinkContract,
    @Optional() @InjectDataSource() private readonly database?: DataSource,
  ) {}

  async execute(data: DeepPartial<AgencyEntity>): Promise<AgencyEntity> {
    return this.database ? serializeDataSourceWrite(this.database, () => this.executeCoordinated(data)) : this.executeCoordinated(data);
  }

  private async executeCoordinated(input: DeepPartial<AgencyEntity>): Promise<AgencyEntity> {
    const data = { ...input, projectId: input.projectId ?? ((await existingDefaultProjectId(this.database)) as UUID | null) };
    this.logger.info(`Creating agency with data ${JSON.stringify(data)}`);
    let agencyData = data;

    if (data.name) {
      const agencies = data.projectId ? await this.agencyRepository.findByProjectId(data.projectId as UUID) : await this.agencyRepository.findAll();
      assertUniqueResourceName(
        'Agency',
        data.name,
        agencies.filter((agency) => agency.projectId === (data.projectId ?? null)),
      );
      agencyData = { ...data, name: data.name.trim() };
    }

    const saved = await this.agencyRepository.create(agencyData);

    try {
      await this.agencyVersionContract.createVersion(saved);
      await this.agencyFinalStepService.ensureTerminalSteps(saved.id);

      if (saved.projectId && this.projectAgencyLinkContract) {
        await this.projectAgencyLinkContract.linkAgencyToProject(saved.projectId as UUID, saved.id as UUID);
      }
    } catch (error) {
      await this.projectAgencyLinkContract?.unlinkAgencyFromAllProjects(saved.id as UUID).catch(() => undefined);
      await this.agencyRepository.delete(saved.id as UUID);
      throw error;
    }

    this.logger.info(`Agency with id ${saved.id} created`);

    return saved;
  }
}

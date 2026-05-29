import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { AgencyVersionEntity } from '../../domain/entities/agency-version.entity';
import { QueryVersionByIdUseCase } from '../../domain/use-cases/query-version-by-id.use-case';
import { QueryVersionsByAgencyUseCase } from '../../domain/use-cases/query-versions-by-agency.use-case';
import { SaveAsNewVersionUseCase } from '../../domain/use-cases/save-as-new-version.use-case';
import { SetCurrentVersionUseCase } from '../../domain/use-cases/set-current-version.use-case';
import type {
  QueryAgencyVersionByIdInput,
  QueryAgencyVersionsByAgencyIdInput,
  SaveAsNewAgencyVersionInput,
  SetCurrentAgencyVersionInput,
} from '../dtos/agency-version.dto';
import {
  AgencyVersionListResponseSchema,
  AgencyVersionResponseSchema,
  QueryAgencyVersionByIdSchema,
  QueryAgencyVersionsByAgencyIdSchema,
  SaveAsNewAgencyVersionSchema,
  SetCurrentAgencyVersionSchema,
} from '../dtos/agency-version.dto';

@Router()
export class AgencyVersionRouter {
  constructor(
    @InjectPinoLogger(AgencyVersionRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryVersionsByAgencyUseCase: QueryVersionsByAgencyUseCase,
    private readonly queryVersionByIdUseCase: QueryVersionByIdUseCase,
    private readonly setCurrentVersionUseCase: SetCurrentVersionUseCase,
    private readonly saveAsNewVersionUseCase: SaveAsNewVersionUseCase,
  ) {}

  @Query({
    input: QueryAgencyVersionsByAgencyIdSchema,
    output: AgencyVersionListResponseSchema,
  })
  async queryVersionsByAgency(@Input() data: QueryAgencyVersionsByAgencyIdInput): Promise<AgencyVersionEntity[]> {
    this.logger.info(`Querying agency versions for agency id ${data.agencyId}`);

    return await this.queryVersionsByAgencyUseCase.execute(data.agencyId);
  }

  @Query({
    input: QueryAgencyVersionByIdSchema,
    output: AgencyVersionResponseSchema,
  })
  async queryVersionById(@Input() data: QueryAgencyVersionByIdInput): Promise<AgencyVersionEntity> {
    this.logger.info(`Querying agency version with id ${data.id}`);

    return await this.queryVersionByIdUseCase.execute(data.id);
  }

  @Mutation({
    input: SetCurrentAgencyVersionSchema,
    output: AgencyVersionResponseSchema,
  })
  async setCurrentVersion(@Input() data: SetCurrentAgencyVersionInput): Promise<AgencyVersionEntity> {
    this.logger.info(`Setting current agency version with id ${data.id}`);

    return await this.setCurrentVersionUseCase.execute(data.id, data.agencyId);
  }

  @Mutation({
    input: SaveAsNewAgencyVersionSchema,
    output: AgencyVersionResponseSchema,
  })
  async saveAsNewVersion(@Input() data: SaveAsNewAgencyVersionInput): Promise<AgencyVersionEntity> {
    this.logger.info(`Saving as new version for agency id ${data.agencyId}`);

    return await this.saveAsNewVersionUseCase.execute(data.agencyId);
  }
}

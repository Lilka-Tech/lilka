import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { PinoLogger } from 'nestjs-pino';
import {
  AgencyListResponse,
  AgencyListResponseSchema,
  AgencyResponse,
  AgencyResponseSchema,
  CreateAgencyInput,
  CreateAgencySchema,
  DeleteAgencyInput,
  DeleteAgencyResponse,
  DeleteAgencyResponseSchema,
  DeleteAgencySchema,
  QueryAgencyByIdInput,
  QueryAgencyByIdSchema,
  UpdateAgencyInput,
  UpdateAgencySchema,
} from '../dtos/agency.dto';
import { CreateAgencyUseCase } from '../../domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from '../../domain/use-cases/delete-agency.use-case';
import { QueryAgenciesUseCase } from '../../domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from '../../domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from '../../domain/use-cases/update-agency.use-case';
import { AgencyEntity } from '../../domain/entities/agency.entity';

@Router()
export class AgencyRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryAgenciesUseCase: QueryAgenciesUseCase,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
    private readonly createAgencyUseCase: CreateAgencyUseCase,
    private readonly updateAgencyUseCase: UpdateAgencyUseCase,
    private readonly deleteAgencyUseCase: DeleteAgencyUseCase,
  ) {}

  @Query({
    output: AgencyListResponseSchema,
  })
  async queryAgencies(): Promise<AgencyEntity[]> {
    this.logger.info('Querying agencies');

    return await this.queryAgenciesUseCase.execute();
  }

  @Query({
    input: QueryAgencyByIdSchema,
    output: AgencyResponseSchema,
  })
  async queryAgencyById(@Input() data: QueryAgencyByIdInput): Promise<AgencyEntity> {
    this.logger.info(`Querying agency with id ${data.id}`);

    return await this.queryAgencyByIdUseCase.execute(data.id);
  }

  @Mutation({
    input: CreateAgencySchema,
    output: AgencyResponseSchema,
  })
  async createAgency(@Input() data: CreateAgencyInput): Promise<AgencyEntity> {
    this.logger.info(`Creating agency with name ${data.name}`);

    return await this.createAgencyUseCase.execute(data);
  }

  @Mutation({
    input: UpdateAgencySchema,
    output: AgencyResponseSchema,
  })
  async updateAgency(@Input() data: UpdateAgencyInput): Promise<AgencyEntity> {
    this.logger.info(`Updating agency with id ${data.id}`);

    return await this.updateAgencyUseCase.execute(data.id, data);
  }

  @Mutation({
    input: DeleteAgencySchema,
    output: DeleteAgencyResponseSchema,
  })
  async deleteAgency(@Input() data: DeleteAgencyInput): Promise<AgencyEntity> {
    this.logger.info(`Deleting agency with id ${data.id}`);

    return await this.deleteAgencyUseCase.execute(data.id);
  }
}
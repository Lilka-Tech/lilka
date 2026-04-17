import { Inject } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  type CreateAgencyInput,
  MutationCreateAgencyInput,
  MutationDeleteAgencyInput,
  MutationUpdateAgencyInput,
  MutationWriteAgencyOutputInput,
  QueryAgencyByIdInput,
  type UpdateAgencyInput,
  type WriteAgencyOutputInput,
} from '@/server/lilka/agencies/domain/dtos/agency.dto';
import { AgencyResponseDto } from '@/server/lilka/agencies/inbound/response-dtos/agency.response-dto';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { CreateAgencyUseCase } from '../../domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from '../../domain/use-cases/delete-agency.use-case';
import { QueryAgenciesUseCase } from '../../domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from '../../domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from '../../domain/use-cases/update-agency.use-case';
import { WriteAgencyOutputUseCase } from '../../domain/use-cases/write-agency-output.use-case';
import { AgencyFormatter } from '../formatters/agency.formatter';

@Router({ alias: 'agencyRouter' })
export class AgencyRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryAgenciesUseCase: QueryAgenciesUseCase,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
    private readonly createAgencyUseCase: CreateAgencyUseCase,
    private readonly updateAgencyUseCase: UpdateAgencyUseCase,
    private readonly deleteAgencyUseCase: DeleteAgencyUseCase,
    private readonly writeAgencyOutputUseCase: WriteAgencyOutputUseCase,
    private readonly agencyFormatter: AgencyFormatter,
    @Inject(DomainErrorMapper) private readonly domainErrorMapper: DomainErrorMapper,
  ) {}

  @Query({
    output: AgencyResponseDto.QueryAgenciesOutput,
  })
  async queryAgencies() {
    this.logger.info(`input={}`);
    try {
      const agencies = await this.queryAgenciesUseCase.execute();
      const result = this.agencyFormatter.toAgencyListResponse(agencies);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryAgencyByIdInput,
    output: AgencyResponseDto.QueryAgencyByIdOutput,
  })
  async queryAgencyById(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const agency = await this.queryAgencyByIdUseCase.execute(data.id);
      const result = agency ? this.agencyFormatter.toAgencyResponse(agency) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationCreateAgencyInput,
    output: AgencyResponseDto.MutationCreateAgencyOutput,
  })
  async createAgency(@Input() data: CreateAgencyInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const agency = await this.domainErrorMapper.runMapped(() => this.createAgencyUseCase.execute(data));
      const result = this.agencyFormatter.toAgencyResponse(agency);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationUpdateAgencyInput,
    output: AgencyResponseDto.MutationUpdateAgencyOutput,
  })
  async updateAgency(@Input() data: UpdateAgencyInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const agency = await this.domainErrorMapper.runMapped(() => this.updateAgencyUseCase.execute(data));
      const result = agency ? this.agencyFormatter.toAgencyResponse(agency) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: z.object({ id: z.string() }),
    output: z.object({ success: z.boolean() }),
  })
  async deleteAgency(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      await this.domainErrorMapper.runMapped(() => this.deleteAgencyUseCase.execute(data.id));
      this.logger.info(`completed`);
      return { success: true };
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationWriteAgencyOutputInput,
  })
  async writeOutput(@Input() data: WriteAgencyOutputInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.domainErrorMapper.runMapped(() => this.writeAgencyOutputUseCase.execute(data.agencyId, data.output));
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}

import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  type CreateAgencyInput,
  MutationCreateAgencyInput,
  MutationUpdateAgencyInput,
  MutationWriteAgencyOutputInput,
  QueryAgencyByIdInput,
  type UpdateAgencyInput,
  type WriteAgencyOutputInput,
} from '@/server/lilka/agencies/domain/dtos/agency.dto';
import { AgencyResponseDto } from '@/server/lilka/agencies/inbound/response-dtos/agency.response-dto';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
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
    private readonly domainErrorMapper: DomainErrorMapper,
  ) {}

  @Query({
    output: AgencyResponseDto.QueryAgenciesOutput,
  })
  async queryAgencies() {
    const [result, error] = await ResultHelper.executeWithLogs(this.logger, `input={}`, async () => {
      const [agencies, err] = await this.queryAgenciesUseCase.execute();
      if (err) throw err;
      if (!agencies) throw new Error('QueryAgenciesUseCase returned no agencies');
      return this.agencyFormatter.toAgencyListResponse(agencies);
    });

    if (error) throw error;
    return result;
  }

  @Query({
    input: QueryAgencyByIdInput,
    output: AgencyResponseDto.QueryAgencyByIdOutput,
  })
  async queryAgencyById(@Input() data: { id: string }) {
    const [result, error] = await ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(data)}`, async () => {
      const [agency, err] = await this.queryAgencyByIdUseCase.execute(data.id);
      if (err) throw err;
      return agency ? this.agencyFormatter.toAgencyResponse(agency) : null;
    });

    if (error) throw error;
    return result;
  }

  @Mutation({
    input: MutationCreateAgencyInput,
    output: AgencyResponseDto.MutationCreateAgencyOutput,
  })
  async createAgency(@Input() data: CreateAgencyInput) {
    const [result, error] = await ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(data)}`, async () => {
      const [agency, err] = await this.domainErrorMapper.runMapped(() => this.createAgencyUseCase.execute(data));
      if (err) throw err;
      if (!agency) throw new Error('CreateAgencyUseCase returned no agency');
      return this.agencyFormatter.toAgencyResponse(agency);
    });

    if (error) throw error;
    return result;
  }

  @Mutation({
    input: MutationUpdateAgencyInput,
    output: AgencyResponseDto.MutationUpdateAgencyOutput,
  })
  async updateAgency(@Input() data: UpdateAgencyInput) {
    const [result, error] = await ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(data)}`, async () => {
      const [agency, err] = await this.domainErrorMapper.runMapped(() => this.updateAgencyUseCase.execute(data));
      if (err) throw err;
      return agency ? this.agencyFormatter.toAgencyResponse(agency) : null;
    });

    if (error) throw error;
    return result;
  }

  @Mutation({
    input: z.object({ id: z.string() }),
    output: z.object({ success: z.boolean() }),
  })
  async deleteAgency(@Input() data: { id: string }) {
    const [result, error] = await ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(data)}`, async () => {
      const [_, err] = await this.domainErrorMapper.runMapped(() => this.deleteAgencyUseCase.execute(data.id));
      if (err) throw err;
      return { success: true };
    });

    if (error) throw error;
    return result;
  }

  @Mutation({
    input: MutationWriteAgencyOutputInput,
  })
  async writeOutput(@Input() data: WriteAgencyOutputInput) {
    const [result, error] = await ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(data)}`, async () => {
      const [res, err] = await this.domainErrorMapper.runMapped(() => this.writeAgencyOutputUseCase.execute(data.agencyId, data.output));
      if (err) throw err;
      return res;
    });

    if (error) throw error;
    return result;
  }
}

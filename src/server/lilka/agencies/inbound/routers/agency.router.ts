import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateAgencyInput,
  MutationCreateAgencyInput,
  MutationCreateAgencyOutput,
  MutationDeleteAgencyInput,
  MutationDeleteAgencyOutput,
  MutationUpdateAgencyInput,
  MutationUpdateAgencyOutput,
  MutationWriteAgencyOutputInput,
  QueryAgenciesOutput,
  QueryAgencyByIdInput,
  QueryAgencyByIdOutput,
  type UpdateAgencyInput,
  type WriteAgencyOutputInput,
} from '@/server/lilka/agencies/domain/dtos/agency.dto';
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
    output: QueryAgenciesOutput,
  })
  async queryAgencies() {
    const agencies = await this.queryAgenciesUseCase.execute();
    return this.agencyFormatter.toDtoList(agencies);
  }

  @Query({
    input: QueryAgencyByIdInput,
    output: QueryAgencyByIdOutput,
  })
  async queryAgencyById(@Input() id: string) {
    const agency = await this.queryAgencyByIdUseCase.execute(id);
    return agency ? this.agencyFormatter.toDto(agency) : null;
  }

  @Mutation({
    input: MutationCreateAgencyInput,
    output: MutationCreateAgencyOutput,
  })
  async createAgency(@Input() data: CreateAgencyInput) {
    const agency = await this.domainErrorMapper.runMapped(() =>
      this.createAgencyUseCase.execute(data),
    );
    return this.agencyFormatter.toDto(agency);
  }

  @Mutation({
    input: MutationUpdateAgencyInput,
    output: MutationUpdateAgencyOutput,
  })
  async updateAgency(@Input() data: UpdateAgencyInput) {
    const agency = await this.domainErrorMapper.runMapped(() =>
      this.updateAgencyUseCase.execute(data),
    );
    return agency ? this.agencyFormatter.toDto(agency) : null;
  }

  @Mutation({
    input: MutationDeleteAgencyInput,
    output: MutationDeleteAgencyOutput,
  })
  deleteAgency(@Input() id: string) {
    return this.domainErrorMapper.runMapped(() => this.deleteAgencyUseCase.execute(id));
  }

  @Mutation({
    input: MutationWriteAgencyOutputInput,
  })
  writeOutput(@Input() data: WriteAgencyOutputInput) {
    return this.domainErrorMapper.runMapped(() =>
      this.writeAgencyOutputUseCase.execute(data.agencyId, data.output),
    );
  }
}

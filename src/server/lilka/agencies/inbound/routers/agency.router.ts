import { Inject } from '@nestjs/common';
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
import { AgencyService } from '../../domain/services/agency.service';
import { AgencyFormatter } from '../formatters/agency.formatter';

@Router({ alias: 'agencyRouter' })
export class AgencyRouter {
  constructor(
    @Inject(AgencyService) private readonly agencyService: AgencyService,
    private readonly agencyFormatter: AgencyFormatter,
    private readonly domainErrorMapper: DomainErrorMapper,
  ) {}

  @Query({
    output: QueryAgenciesOutput,
  })
  async queryAgencies() {
    const agencies = await this.agencyService.queryAgencies();
    return this.agencyFormatter.toDtoList(agencies);
  }

  @Query({
    input: QueryAgencyByIdInput,
    output: QueryAgencyByIdOutput,
  })
  async queryAgencyById(@Input() id: string) {
    const agency = await this.agencyService.queryAgencyById(id);
    return agency ? this.agencyFormatter.toDto(agency) : null;
  }

  @Mutation({
    input: MutationCreateAgencyInput,
    output: MutationCreateAgencyOutput,
  })
  async createAgency(@Input() data: CreateAgencyInput) {
    const agency = await this.domainErrorMapper.runMapped(() =>
      this.agencyService.createAgency(data),
    );
    return this.agencyFormatter.toDto(agency);
  }

  @Mutation({
    input: MutationUpdateAgencyInput,
    output: MutationUpdateAgencyOutput,
  })
  async updateAgency(@Input() data: UpdateAgencyInput) {
    const agency = await this.domainErrorMapper.runMapped(() =>
      this.agencyService.updateAgency(data),
    );
    return agency ? this.agencyFormatter.toDto(agency) : null;
  }

  @Mutation({
    input: MutationDeleteAgencyInput,
    output: MutationDeleteAgencyOutput,
  })
  deleteAgency(@Input() id: string) {
    return this.domainErrorMapper.runMapped(() => this.agencyService.deleteAgency(id));
  }

  @Mutation({
    input: MutationWriteAgencyOutputInput,
  })
  writeOutput(@Input() data: WriteAgencyOutputInput) {
    return this.domainErrorMapper.runMapped(() =>
      this.agencyService.writeOutput(data.agencyId, data.output),
    );
  }
}

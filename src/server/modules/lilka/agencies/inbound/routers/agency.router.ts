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
} from '@/server/modules/lilka/agencies/inbound/dtos/agency.dtos';
import { AgencyService } from '../../domain/services/agency.service';

@Router()
export class AgencyRouter {
  constructor(private readonly agencyService: AgencyService) {}

  @Query({
    output: QueryAgenciesOutput,
  })
  queryAgencies() {
    return this.agencyService.queryAgencies();
  }

  @Query({
    input: QueryAgencyByIdInput,
    output: QueryAgencyByIdOutput,
  })
  queryAgencyById(
    @Input()
    id: string,
  ) {
    return this.agencyService.queryAgencyById(id);
  }

  @Mutation({
    input: MutationCreateAgencyInput,
    output: MutationCreateAgencyOutput,
  })
  createAgency(
    @Input()
    data: CreateAgencyInput,
  ) {
    return this.agencyService.createAgency(data);
  }

  @Mutation({
    input: MutationUpdateAgencyInput,
    output: MutationUpdateAgencyOutput,
  })
  updateAgency(
    @Input()
    data: UpdateAgencyInput,
  ) {
    return this.agencyService.updateAgency(data);
  }

  @Mutation({
    input: MutationDeleteAgencyInput,
    output: MutationDeleteAgencyOutput,
  })
  deleteAgency(
    @Input()
    id: string,
  ) {
    return this.agencyService.deleteAgency(id);
  }

  @Mutation({
    input: MutationWriteAgencyOutputInput,
  })
  writeOutput(@Input() data: WriteAgencyOutputInput) {
    return this.agencyService.writeOutput(data.agencyId, data.output);
  }
}

import type { TextStreamPart, ToolSet } from 'ai';
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import {
  type CreateAgencyInput,
  type ExecuteAgencyInput,
  MutationCreateAgency,
  MutationDeleteAgency,
  MutationExecuteAgency,
  MutationUpdateAgency,
  QueryAgencies,
  QueryAgencyById,
  type UpdateAgencyInput,
} from '@/server/modules/agencies/inbound/dtos/agency.dtos';
import { AgencyService } from '../../domain/services/agency.service';

@Router()
export class AgencyRouter {
  constructor(private readonly agencyService: AgencyService) {}

  @Query({
    output: QueryAgencies.output,
  })
  queryAgencies() {
    return this.agencyService.queryAgencies();
  }

  @Query({
    input: QueryAgencyById.input,
    output: QueryAgencyById.output,
  })
  queryAgencyById(
    @Input()
    id: string,
  ) {
    return this.agencyService.queryAgencyById(id);
  }

  @Mutation({
    input: MutationCreateAgency.input,
    output: MutationCreateAgency.output,
  })
  createAgency(
    @Input()
    data: CreateAgencyInput,
  ) {
    return this.agencyService.createAgency(data);
  }

  @Mutation({
    input: MutationUpdateAgency.input,
    output: MutationUpdateAgency.output,
  })
  updateAgency(
    @Input()
    data: UpdateAgencyInput,
  ) {
    return this.agencyService.updateAgency(data);
  }

  @Mutation({
    input: MutationDeleteAgency.input,
    output: MutationDeleteAgency.output,
  })
  deleteAgency(
    @Input()
    id: string,
  ) {
    return this.agencyService.deleteAgency(id);
  }

  @Subscription({
    input: MutationExecuteAgency.input,
  })
  executeAgency(
    @Input()
    data: ExecuteAgencyInput,
  ): AsyncGenerator<TextStreamPart<ToolSet>, string, unknown> {
    return this.agencyService.executeAgency(data);
  }
}

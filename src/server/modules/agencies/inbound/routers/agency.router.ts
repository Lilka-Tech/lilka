import type { TextStreamPart, ToolSet } from 'ai';
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import {
  type CreateAgencyInput,
  type ExecuteAgencyInput,
  MutationCreateAgencyInput,
  MutationCreateAgencyOutput,
  MutationDeleteAgencyInput,
  MutationDeleteAgencyOutput,
  MutationExecuteAgencyInput,
  MutationUpdateAgencyInput,
  MutationUpdateAgencyOutput,
  QueryAgenciesOutput,
  QueryAgencyByIdInput,
  QueryAgencyByIdOutput,
  type UpdateAgencyInput,
} from '@/server/modules/agencies/inbound/dtos/agency.dtos';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import type { QualityGateResultEvent, StepContextEvent } from '@/shared/stream-events';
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

  @Subscription({
    input: MutationExecuteAgencyInput,
  })
  executeAgency(
    @Input()
    data: ExecuteAgencyInput,
  ): AsyncGenerator<
    TextStreamPart<ToolSet> | SubagentStreamEvent | StepContextEvent | QualityGateResultEvent,
    string,
    unknown
  > {
    return this.agencyService.executeAgency(data);
  }
}

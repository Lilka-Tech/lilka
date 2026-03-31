import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { TriggerService } from '../../domain/services/trigger.service';
import {
  type CreateTriggerInput,
  MutationCreateTriggerInput,
  MutationCreateTriggerOutput,
  MutationDeleteTriggerInput,
  MutationDeleteTriggerOutput,
  MutationUpdateTriggerInput,
  MutationUpdateTriggerOutput,
  QueryTriggerByIdInput,
  QueryTriggerByIdOutput,
  QueryTriggersOutput,
  type UpdateTriggerInput,
} from '../../inbound/dtos/trigger.dtos';

@Router()
export class TriggerRouter {
  constructor(private readonly triggerService: TriggerService) {}

  @Query({
    output: QueryTriggersOutput,
  })
  queryTriggers() {
    return this.triggerService.queryTriggers();
  }

  @Query({
    input: QueryTriggerByIdInput,
    output: QueryTriggerByIdOutput,
  })
  queryTriggerById(@Input() id: string) {
    return this.triggerService.queryTriggerById(id);
  }

  @Mutation({
    input: MutationCreateTriggerInput,
    output: MutationCreateTriggerOutput,
  })
  createTrigger(@Input() data: CreateTriggerInput) {
    return this.triggerService.createTrigger(data);
  }

  @Mutation({
    input: MutationUpdateTriggerInput,
    output: MutationUpdateTriggerOutput,
  })
  updateTrigger(@Input() data: UpdateTriggerInput) {
    return this.triggerService.updateTrigger(data);
  }

  @Mutation({
    input: MutationDeleteTriggerInput,
    output: MutationDeleteTriggerOutput,
  })
  async deleteTrigger(@Input() id: string) {
    await this.triggerService.deleteTrigger(id);
    return { success: true };
  }
}

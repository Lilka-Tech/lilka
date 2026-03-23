import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { TriggerService } from '../../domain/services/trigger.service';
import {
  type CreateTriggerInput,
  MutationCreateTrigger,
  MutationDeleteTrigger,
  MutationUpdateTrigger,
  QueryTriggerById,
  QueryTriggers,
  type UpdateTriggerInput,
} from '../../inbound/dtos/trigger.dtos';

@Router()
export class TriggerRouter {
  constructor(private readonly triggerService: TriggerService) {}

  @Query({
    output: QueryTriggers.output,
  })
  queryTriggers() {
    return this.triggerService.queryTriggers();
  }

  @Query({
    input: QueryTriggerById.input,
    output: QueryTriggerById.output,
  })
  queryTriggerById(@Input() id: string) {
    return this.triggerService.queryTriggerById(id);
  }

  @Mutation({
    input: MutationCreateTrigger.input,
    output: MutationCreateTrigger.output,
  })
  createTrigger(@Input() data: CreateTriggerInput) {
    return this.triggerService.createTrigger(data);
  }

  @Mutation({
    input: MutationUpdateTrigger.input,
    output: MutationUpdateTrigger.output,
  })
  updateTrigger(@Input() data: UpdateTriggerInput) {
    return this.triggerService.updateTrigger(data);
  }

  @Mutation({
    input: MutationDeleteTrigger.input,
    output: MutationDeleteTrigger.output,
  })
  deleteTrigger(@Input() id: string) {
    return this.triggerService.deleteTrigger(id);
  }
}

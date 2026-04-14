import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import * as cron from 'node-cron';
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
  QueryValidateCronInput,
  QueryValidateCronOutput,
  type UpdateTriggerInput,
} from '../../domain/dtos/trigger.dto';
import { TriggerService } from '../../domain/services/trigger.service';

@Router({ alias: 'triggerRouter' })
export class TriggerRouter {
  constructor(@Inject(TriggerService) private readonly triggerService: TriggerService) {}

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

  @Query({
    input: QueryValidateCronInput,
    output: QueryValidateCronOutput,
  })
  validateCronExpression(@Input() expression: string) {
    return { valid: cron.validate(expression) };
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

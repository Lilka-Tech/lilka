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
import { TriggerFormatter } from '../formatters/trigger.formatter';

@Router({ alias: 'triggerRouter' })
export class TriggerRouter {
  constructor(
    @Inject(TriggerService) private readonly triggerService: TriggerService,
    private readonly triggerFormatter: TriggerFormatter,
  ) {}

  @Query({
    output: QueryTriggersOutput,
  })
  async queryTriggers() {
    const triggers = await this.triggerService.queryTriggers();
    return this.triggerFormatter.toDtoList(triggers);
  }

  @Query({
    input: QueryTriggerByIdInput,
    output: QueryTriggerByIdOutput,
  })
  async queryTriggerById(@Input() id: string) {
    const trigger = await this.triggerService.queryTriggerById(id);
    return trigger ? this.triggerFormatter.toDto(trigger) : null;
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
  async createTrigger(@Input() data: CreateTriggerInput) {
    const trigger = await this.triggerService.createTrigger(data);
    return this.triggerFormatter.toDto(trigger);
  }

  @Mutation({
    input: MutationUpdateTriggerInput,
    output: MutationUpdateTriggerOutput,
  })
  async updateTrigger(@Input() data: UpdateTriggerInput) {
    const trigger = await this.triggerService.updateTrigger(data);
    return trigger ? this.triggerFormatter.toDto(trigger) : null;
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

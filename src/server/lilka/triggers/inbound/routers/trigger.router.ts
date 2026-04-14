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
import { CreateTriggerUseCase } from '../../domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '../../domain/use-cases/delete-trigger.use-case';
import { QueryTriggerByIdUseCase } from '../../domain/use-cases/query-trigger-by-id.use-case';
import { QueryTriggersUseCase } from '../../domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '../../domain/use-cases/update-trigger.use-case';
import { TriggerFormatter } from '../formatters/trigger.formatter';

@Router({ alias: 'triggerRouter' })
export class TriggerRouter {
  constructor(
    private readonly queryTriggersUseCase: QueryTriggersUseCase,
    private readonly queryTriggerByIdUseCase: QueryTriggerByIdUseCase,
    private readonly createTriggerUseCase: CreateTriggerUseCase,
    private readonly updateTriggerUseCase: UpdateTriggerUseCase,
    private readonly deleteTriggerUseCase: DeleteTriggerUseCase,
    private readonly triggerFormatter: TriggerFormatter,
  ) {}

  @Query({
    output: QueryTriggersOutput,
  })
  async queryTriggers() {
    const triggers = await this.queryTriggersUseCase.execute();
    return this.triggerFormatter.toDtoList(triggers);
  }

  @Query({
    input: QueryTriggerByIdInput,
    output: QueryTriggerByIdOutput,
  })
  async queryTriggerById(@Input() id: string) {
    const trigger = await this.queryTriggerByIdUseCase.execute(id);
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
    const trigger = await this.createTriggerUseCase.execute(data);
    return this.triggerFormatter.toDto(trigger);
  }

  @Mutation({
    input: MutationUpdateTriggerInput,
    output: MutationUpdateTriggerOutput,
  })
  async updateTrigger(@Input() data: UpdateTriggerInput) {
    const trigger = await this.updateTriggerUseCase.execute(data);
    return trigger ? this.triggerFormatter.toDto(trigger) : null;
  }

  @Mutation({
    input: MutationDeleteTriggerInput,
    output: MutationDeleteTriggerOutput,
  })
  async deleteTrigger(@Input() id: string) {
    await this.deleteTriggerUseCase.execute(id);
    return { success: true };
  }
}

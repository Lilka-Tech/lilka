import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import * as cron from 'node-cron';
import { z } from 'zod';
import { RouterHelper } from '@/server/shared/helpers/router.helper';
import {
  type CreateTriggerInput,
  MutationCreateTriggerInput,
  MutationUpdateTriggerInput,
  QueryTriggerByIdInput,
  QueryValidateCronInput,
  type UpdateTriggerInput,
} from '../../domain/dtos/trigger.dto';
import { CreateTriggerUseCase } from '../../domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '../../domain/use-cases/delete-trigger.use-case';
import { QueryTriggerByIdUseCase } from '../../domain/use-cases/query-trigger-by-id.use-case';
import { QueryTriggersUseCase } from '../../domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '../../domain/use-cases/update-trigger.use-case';
import { TriggerFormatter } from '../formatters/trigger.formatter';
import { TriggerResponseDto } from '../response-dtos/trigger.response-dto';

@Router({ alias: 'triggerRouter' })
export class TriggerRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryTriggersUseCase: QueryTriggersUseCase,
    private readonly queryTriggerByIdUseCase: QueryTriggerByIdUseCase,
    private readonly createTriggerUseCase: CreateTriggerUseCase,
    private readonly updateTriggerUseCase: UpdateTriggerUseCase,
    private readonly deleteTriggerUseCase: DeleteTriggerUseCase,
    private readonly triggerFormatter: TriggerFormatter,
  ) {}

  @Query({
    output: TriggerResponseDto.QueryTriggersResponse,
  })
  async queryTriggers() {
    return RouterHelper.executeWithLogs(this.logger, {}, async () => {
      const triggers = await this.queryTriggersUseCase.execute();
      return this.triggerFormatter.toTriggerListResponse(triggers);
    });
  }

  @Query({
    input: QueryTriggerByIdInput,
    output: TriggerResponseDto.QueryTriggerByIdResponse,
  })
  async queryTriggerById(@Input() data: { id: string }) {
    return RouterHelper.executeWithLogs(this.logger, data, async () => {
      const trigger = await this.queryTriggerByIdUseCase.execute(data.id);
      return trigger ? this.triggerFormatter.toTriggerResponse(trigger) : null;
    });
  }

  @Query({
    input: QueryValidateCronInput,
    output: TriggerResponseDto.QueryValidateCronResponse,
  })
  validateCronExpression(@Input() data: { expression: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const result = { valid: cron.validate(data.expression) };
    this.logger.info(`completed`);
    return result;
  }

  @Mutation({
    input: MutationCreateTriggerInput,
    output: TriggerResponseDto.MutationCreateTriggerResponse,
  })
  async createTrigger(@Input() data: CreateTriggerInput) {
    return RouterHelper.executeWithLogs(this.logger, data, async () => {
      const trigger = await this.createTriggerUseCase.execute(data);
      return this.triggerFormatter.toTriggerResponse(trigger);
    });
  }

  @Mutation({
    input: MutationUpdateTriggerInput,
    output: TriggerResponseDto.MutationUpdateTriggerResponse,
  })
  async updateTrigger(@Input() data: UpdateTriggerInput) {
    return RouterHelper.executeWithLogs(this.logger, data, async () => {
      const trigger = await this.updateTriggerUseCase.execute(data);
      return trigger ? this.triggerFormatter.toTriggerResponse(trigger) : null;
    });
  }

  @Mutation({
    input: z.object({ id: z.string() }),
    output: z.object({ success: z.boolean() }),
  })
  async deleteTrigger(@Input() data: { id: string }) {
    return RouterHelper.executeWithLogs(this.logger, data, async () => {
      await this.deleteTriggerUseCase.execute(data.id);
      return { success: true };
    });
  }
}

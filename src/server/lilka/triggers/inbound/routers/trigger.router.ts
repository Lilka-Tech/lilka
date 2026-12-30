import { Optional } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import * as cron from 'node-cron';
import { CronJobRegistryContract } from '@/server/lilka/scheduler/domain/contracts/cron-job-registry.contract';
import { throwDomainError } from '@/server/shared/trpc/domain-error';
import { DotAgentsTriggerPackLoaderService } from '../../application/services/dotagents-trigger-pack-loader.service';
import { CreateTriggerUseCase } from '../../domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '../../domain/use-cases/delete-trigger.use-case';
import { QueryTriggerByIdUseCase } from '../../domain/use-cases/query-trigger-by-id.use-case';
import { QueryTriggersUseCase } from '../../domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '../../domain/use-cases/update-trigger.use-case';
import {
  type CreateTriggerInput,
  CreateTriggerPackInput,
  DeleteTriggerPackInput,
  DeleteTriggerResponseSchema,
  InstallOfficialTriggerPackInput,
  ListTriggerPacksInput,
  MutationCreateTriggerInput,
  MutationDeleteTriggerInput,
  MutationUpdateTriggerInput,
  OfficialTriggerPackSummarySchema,
  QueryTriggerByIdInput,
  QueryTriggersInput,
  QueryValidateCronInput,
  SavePackTriggerInput,
  ScopedTriggerPackSchema,
  TogglePackTriggerInput,
  TriggerListResponseSchema,
  TriggerPackTriggerSummarySchema,
  TriggerResponseSchema,
  toTriggerListResponse,
  toTriggerResponse,
  type UpdateTriggerInput,
  ValidateCronResponseSchema,
} from '../dtos/trigger.dto';

@Router()
export class TriggerRouter {
  constructor(
    @InjectPinoLogger(TriggerRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryTriggersUseCase: QueryTriggersUseCase,
    private readonly queryTriggerByIdUseCase: QueryTriggerByIdUseCase,
    private readonly createTriggerUseCase: CreateTriggerUseCase,
    private readonly updateTriggerUseCase: UpdateTriggerUseCase,
    private readonly deleteTriggerUseCase: DeleteTriggerUseCase,
    @Optional() private readonly scheduler?: CronJobRegistryContract,
    @Optional() private readonly packLoader?: DotAgentsTriggerPackLoaderService,
  ) {}

  @Query({
    input: QueryTriggersInput,
    output: TriggerListResponseSchema,
  })
  async queryTriggers(@Input() data: { projectId: string }) {
    this.logger.debug(`input=${JSON.stringify(data)}`);

    const triggers = await this.queryTriggersUseCase.execute(data.projectId);

    // Behavior-owned triggers (marker set) and server-managed history triggers are configured in
    // the Behaviors hub / profile and hidden from the Triggers page.
    const visible = triggers.filter((trigger) => !trigger.historySettingId);

    this.logger.debug(`completed count=${visible.length}`);
    return Promise.all(
      toTriggerListResponse(visible).map(async (trigger) =>
        trigger.type !== 'cron'
          ? trigger
          : {
              ...trigger,
              scheduler: {
                ...(this.scheduler?.state(trigger.id) ?? { registered: false, nextFireAt: null }),
                nextFireAt: trigger.isActive ? (trigger.scheduledAt ?? this.scheduler?.state(trigger.id).nextFireAt ?? null) : null,
                ...(await (this.queryTriggersUseCase.executionObservation?.(trigger.id, data.projectId) ??
                  Promise.resolve({
                    lastAttemptAt: null,
                    lastTaskId: null,
                    lastTaskStatus: null,
                    lastTaskAgencyId: null,
                    lastRunId: null,
                    lastConversationId: null,
                    lastErrorCode: null,
                  }))),
                historyCoverage: 'durable_attempts_with_legacy_tasks' as const,
              },
            },
      ),
    );
  }

  @Query({
    input: QueryTriggerByIdInput,
    output: TriggerResponseSchema.nullable(),
  })
  async queryTriggerById(@Input() data: { projectId: string; id: string }) {
    this.logger.debug(`input=${JSON.stringify(data)}`);

    const trigger = await this.queryTriggerByIdUseCase.execute(data.projectId, data.id);

    this.logger.debug(`completed found=${Boolean(trigger)}`);
    return trigger ? toTriggerResponse(trigger) : null;
  }

  @Query({
    input: QueryValidateCronInput,
    output: ValidateCronResponseSchema,
  })
  validateCronExpression(@Input() data: { expression: string }) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const result = { valid: cron.validate(data.expression) };
    this.logger.debug(`completed`);
    return result;
  }

  @Mutation({
    input: MutationCreateTriggerInput,
    output: TriggerResponseSchema,
  })
  async createTrigger(@Input() data: CreateTriggerInput, @Ctx() ctx?: { userId?: string | null }) {
    assertOptionalDesktopActor(ctx);
    this.logger.debug(`input=${JSON.stringify({ type: data.type, agencyId: data.agencyId })}`);

    const trigger = await this.createTriggerUseCase.execute(data).catch(throwDomainError);

    this.logger.debug(`completed id=${trigger.id}`);
    return toTriggerResponse(trigger);
  }

  @Mutation({
    input: MutationUpdateTriggerInput,
    output: TriggerResponseSchema.nullable(),
  })
  async updateTrigger(@Input() data: UpdateTriggerInput, @Ctx() ctx?: { userId?: string | null }) {
    assertOptionalDesktopActor(ctx);
    this.logger.debug(`input=${JSON.stringify({ id: data.id })}`);

    const trigger = await this.updateTriggerUseCase.execute(data).catch(throwDomainError);

    this.logger.debug(`completed found=${Boolean(trigger)}`);
    return trigger ? toTriggerResponse(trigger) : null;
  }

  @Mutation({
    input: MutationDeleteTriggerInput,
    output: DeleteTriggerResponseSchema,
  })
  async deleteTrigger(@Input() data: { projectId: string; id: string }, @Ctx() ctx?: { userId?: string | null }) {
    assertOptionalDesktopActor(ctx);
    this.logger.info(`Deleting trigger with id ${data.id}`);

    await this.deleteTriggerUseCase.execute(data.projectId, data.id);

    return { success: true };
  }

  @Query({
    input: ListTriggerPacksInput,
    output: ScopedTriggerPackSchema.array(),
  })
  async listTriggerPacks(@Input() data: { projectId?: string | null }) {
    if (!this.packLoader) return [];
    return this.packLoader.listTriggerPacks({ projectId: data.projectId ?? null });
  }

  @Mutation({
    input: CreateTriggerPackInput,
    output: ScopedTriggerPackSchema,
  })
  async createTriggerPack(@Input() data: Parameters<DotAgentsTriggerPackLoaderService['createTriggerPack']>[0], @Ctx() ctx?: { userId?: string | null }) {
    assertOptionalDesktopActor(ctx);
    if (!this.packLoader) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Trigger pack loader unavailable' });
    return this.packLoader.createTriggerPack(data).catch(throwDomainError);
  }

  @Mutation({
    input: SavePackTriggerInput,
    output: TriggerPackTriggerSummarySchema,
  })
  async savePackTrigger(@Input() data: Parameters<DotAgentsTriggerPackLoaderService['savePackTrigger']>[0], @Ctx() ctx?: { userId?: string | null }) {
    assertOptionalDesktopActor(ctx);
    if (!this.packLoader) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Trigger pack loader unavailable' });
    return this.packLoader.savePackTrigger(data).catch(throwDomainError);
  }

  @Mutation({
    input: TogglePackTriggerInput,
    output: TriggerPackTriggerSummarySchema,
  })
  async togglePackTrigger(@Input() data: Parameters<DotAgentsTriggerPackLoaderService['togglePackTrigger']>[0], @Ctx() ctx?: { userId?: string | null }) {
    assertOptionalDesktopActor(ctx);
    if (!this.packLoader) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Trigger pack loader unavailable' });
    return this.packLoader.togglePackTrigger(data).catch(throwDomainError);
  }

  @Mutation({
    input: DeleteTriggerPackInput,
    output: DeleteTriggerResponseSchema,
  })
  async deleteTriggerPack(@Input() data: Parameters<DotAgentsTriggerPackLoaderService['deleteTriggerPack']>[0], @Ctx() ctx?: { userId?: string | null }) {
    assertOptionalDesktopActor(ctx);
    if (!this.packLoader) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Trigger pack loader unavailable' });
    await this.packLoader.deleteTriggerPack(data).catch(throwDomainError);
    return { success: true };
  }

  @Query({
    input: ListTriggerPacksInput,
    output: OfficialTriggerPackSummarySchema.array(),
  })
  async listOfficialTriggerPacks(@Input() data: { projectId?: string | null }) {
    if (!this.packLoader) return [];
    return this.packLoader.listOfficialTriggerPacks({ projectId: data.projectId ?? null });
  }

  @Mutation({
    input: InstallOfficialTriggerPackInput,
    output: ScopedTriggerPackSchema,
  })
  async installOfficialTriggerPack(
    @Input() data: Parameters<DotAgentsTriggerPackLoaderService['installOfficialTriggerPack']>[0],
    @Ctx() ctx?: { userId?: string | null },
  ) {
    assertOptionalDesktopActor(ctx);
    if (!this.packLoader) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Trigger pack loader unavailable' });
    return this.packLoader.installOfficialTriggerPack(data).catch(throwDomainError);
  }
}

function assertOptionalDesktopActor(ctx?: { userId?: string | null }): void {
  if (ctx !== undefined && !ctx.userId) {
    throw new TRPCError({ code: 'UNAUTHORIZED', message: 'AUTHENTICATION_REQUIRED' });
  }
}

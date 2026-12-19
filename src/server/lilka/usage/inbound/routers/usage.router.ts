import { BadRequestException, ConflictException, Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { ManageUsageAliasesUseCase } from '../../domain/use-cases/manage-usage-aliases.use-case';
import { ManageUsageCollectorSettingsUseCase } from '../../domain/use-cases/manage-usage-collector-settings.use-case';
import { ManageUsageSubscriptionsUseCase } from '../../domain/use-cases/manage-usage-subscriptions.use-case';
import { QueryUsageDashboardUseCase } from '../../domain/use-cases/query-usage-dashboard.use-case';
import { QueryUsageQuotasUseCase } from '../../domain/use-cases/query-usage-quotas.use-case';
import { SyncUsageSourcesUseCase } from '../../domain/use-cases/sync-usage-sources.use-case';
import {
  type DeleteUsageAliasDto,
  DeleteUsageAliasInputSchema,
  DeleteUsageAliasResponseSchema,
  type DeleteUsageSubscriptionDto,
  DeleteUsageSubscriptionInputSchema,
  type QueryUsageDashboardDto,
  QueryUsageDashboardInputSchema,
  type QueryUsageQuotasDto,
  QueryUsageQuotasInputSchema,
  type SetUsageAliasDto,
  SetUsageAliasInputSchema,
  SetUsageAliasResponseSchema,
  type SyncUsageSourcesDto,
  SyncUsageSourcesInputSchema,
  SyncUsageSourcesResponseSchema,
  type UpdateUsageCollectorSettingsDto,
  UpdateUsageCollectorSettingsInputSchema,
  type UpsertUsageSubscriptionDto,
  UpsertUsageSubscriptionInputSchema,
  UsageAliasListResponseSchema,
  UsageCollectorSettingsResponseSchema,
  UsageDashboardResponseSchema,
  UsageQuotasResponseSchema,
  UsageSubscriptionListResponseSchema,
  UsageSubscriptionResponseSchema,
  UsageSuccessResponseSchema,
} from '../dtos/usage.dto';

@Injectable()
@Router()
export class UsageRouter implements OnModuleInit {
  constructor(
    @InjectPinoLogger(UsageRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryUsageDashboardUseCase: QueryUsageDashboardUseCase,
    private readonly queryUsageQuotasUseCase: QueryUsageQuotasUseCase,
    private readonly manageUsageSubscriptionsUseCase: ManageUsageSubscriptionsUseCase,
    private readonly manageUsageAliasesUseCase: ManageUsageAliasesUseCase,
    private readonly syncUsageSourcesUseCase: SyncUsageSourcesUseCase,
    private readonly manageUsageCollectorSettingsUseCase: ManageUsageCollectorSettingsUseCase,
  ) {}

  onModuleInit(): void {
    this.logger.debug('UsageRouter ready');
  }

  @Query({ input: QueryUsageDashboardInputSchema, output: UsageDashboardResponseSchema })
  getDashboard(@Input() input?: QueryUsageDashboardDto) {
    return this.queryUsageDashboardUseCase.execute(input);
  }

  @Query({ input: QueryUsageQuotasInputSchema, output: UsageQuotasResponseSchema })
  getQuotas(@Input() input?: QueryUsageQuotasDto) {
    return this.queryUsageQuotasUseCase.execute(input);
  }

  @Query({ output: UsageSubscriptionListResponseSchema })
  async listSubscriptions() {
    const result = await this.manageUsageSubscriptionsUseCase.list();
    return {
      subscriptions: result.subscriptions,
      presets: [...result.presets],
      suggestions: result.suggestions,
    };
  }

  @Mutation({ input: UpsertUsageSubscriptionInputSchema, output: UsageSubscriptionResponseSchema })
  async upsertSubscription(@Input() input: UpsertUsageSubscriptionDto) {
    this.logger.info({ subscriptionId: input.id ?? null, presetId: input.presetId ?? null }, 'Upserting usage subscription');
    try {
      return await this.manageUsageSubscriptionsUseCase.upsert(input);
    } catch (error) {
      throwUsageError(error);
    }
  }

  @Mutation({ input: DeleteUsageSubscriptionInputSchema, output: UsageSuccessResponseSchema })
  async deleteSubscription(@Input() input: DeleteUsageSubscriptionDto) {
    this.logger.info({ subscriptionId: input.id }, 'Deleting usage subscription');
    try {
      return await this.manageUsageSubscriptionsUseCase.delete(input.id);
    } catch (error) {
      throwUsageError(error);
    }
  }

  @Query({ output: UsageAliasListResponseSchema })
  listAliases() {
    return this.manageUsageAliasesUseCase.list();
  }

  @Mutation({ input: SetUsageAliasInputSchema, output: SetUsageAliasResponseSchema })
  async setAlias(@Input() input: SetUsageAliasDto) {
    this.logger.info({ pattern: input.pattern, targetModelId: input.targetModelId }, 'Setting usage model alias');
    try {
      return await this.manageUsageAliasesUseCase.set(input);
    } catch (error) {
      throwUsageError(error);
    }
  }

  @Mutation({ input: DeleteUsageAliasInputSchema, output: DeleteUsageAliasResponseSchema })
  async deleteAlias(@Input() input: DeleteUsageAliasDto) {
    this.logger.info({ pattern: input.pattern }, 'Deleting usage model alias');
    try {
      return await this.manageUsageAliasesUseCase.delete(input.pattern);
    } catch (error) {
      throwUsageError(error);
    }
  }

  @Mutation({ input: SyncUsageSourcesInputSchema, output: SyncUsageSourcesResponseSchema })
  syncNow(@Input() input?: SyncUsageSourcesDto) {
    this.logger.info({ force: Boolean(input?.force), quotasOnly: Boolean(input?.quotasOnly), source: input?.source ?? null }, 'Running usage sync');
    return this.syncUsageSourcesUseCase.execute(input);
  }

  @Query({ output: UsageCollectorSettingsResponseSchema })
  getCollectorSettings() {
    return this.manageUsageCollectorSettingsUseCase.get();
  }

  @Mutation({ input: UpdateUsageCollectorSettingsInputSchema, output: UsageCollectorSettingsResponseSchema })
  async updateCollectorSettings(@Input() input: UpdateUsageCollectorSettingsDto) {
    this.logger.info({ externalSyncEnabled: input.externalSyncEnabled, liveQuotasEnabled: input.liveQuotasEnabled }, 'Updating usage collector settings');
    try {
      return await this.manageUsageCollectorSettingsUseCase.update(input);
    } catch (error) {
      throwUsageError(error);
    }
  }
}

function throwUsageError(error: unknown): never {
  if (error instanceof BadRequestException) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
  }
  if (error instanceof ConflictException) {
    throw new TRPCError({ code: 'CONFLICT', message: error.message, cause: error });
  }
  if (error instanceof NotFoundException) {
    throw new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error });
  }
  throw error;
}

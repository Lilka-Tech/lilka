import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateProviderInput,
  CreateProviderSchema,
  DeleteProviderResponseSchema,
  DeleteProviderSchema,
  ProviderListResponseSchema,
  ProviderResponseSchema,
  QueryProviderByIdSchema,
  SyncAllModelsResultSchema,
  type TestProviderInput,
  TestProviderResponseSchema,
  TestProviderSchema,
  toProviderListResponse,
  toProviderResponse,
  type UpdateProviderInput,
  UpdateProviderSchema,
} from '@/server/lilka/providers/inbound/dtos/provider.dto';
import { UserSettingsRepository } from '@/server/lilka/user-settings/domain/repositories/user-settings.repository';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { sanitizeProviderForLog } from '../../domain/services/provider-log-sanitizer.service';
import { CreateProviderUseCase } from '../../domain/use-cases/create-provider.use-case';
import { DeleteProviderUseCase } from '../../domain/use-cases/delete-provider.use-case';
import { QueryProviderByIdUseCase } from '../../domain/use-cases/query-provider-by-id.use-case';
import { QueryProvidersUseCase } from '../../domain/use-cases/query-providers.use-case';
import { SyncAllModelsUseCase } from '../../domain/use-cases/sync-all-models.use-case';
import { TestProviderUseCase } from '../../domain/use-cases/test-provider.use-case';
import { UpdateProviderUseCase } from '../../domain/use-cases/update-provider.use-case';

@Router()
export class ProviderRouter {
  constructor(
    @InjectPinoLogger(ProviderRouter.name)
    private readonly logger: PinoLogger,
    private readonly createProviderUseCase: CreateProviderUseCase,
    private readonly deleteProviderUseCase: DeleteProviderUseCase,
    private readonly queryProviderByIdUseCase: QueryProviderByIdUseCase,
    private readonly queryProvidersUseCase: QueryProvidersUseCase,
    private readonly syncAllModelsUseCase: SyncAllModelsUseCase,
    private readonly testProviderUseCase: TestProviderUseCase,
    private readonly updateProviderUseCase: UpdateProviderUseCase,
    private readonly getOrCreateDefaultUserSettingsUseCase: GetOrCreateDefaultUserSettingsUseCase,
    private readonly userSettingsRepository: UserSettingsRepository,
  ) {}

  @Query({
    output: ProviderListResponseSchema,
  })
  async queryProviders() {
    this.logger.debug(`input={}`);
    try {
      const providers = await this.queryProvidersUseCase.execute();
      const result = toProviderListResponse(providers);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryProviderByIdSchema,
    output: ProviderResponseSchema.nullable(),
  })
  async queryProviderById(@Input() id: string) {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const provider = await this.queryProviderByIdUseCase.execute(id);
      const result = provider ? toProviderResponse(provider) : null;
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: CreateProviderSchema,
    output: ProviderResponseSchema,
  })
  async createProvider(@Input() data: CreateProviderInput) {
    this.logger.debug(`input=${JSON.stringify(sanitizeProviderForLog(data))}`);
    try {
      const provider = await this.createProviderUseCase.execute(data);
      const result = toProviderResponse(provider);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: UpdateProviderSchema,
    output: ProviderResponseSchema.nullable(),
  })
  async updateProvider(@Input() data: UpdateProviderInput) {
    this.logger.debug(`input=${JSON.stringify(sanitizeProviderForLog(data))}`);
    try {
      const provider = await this.updateProviderUseCase.execute(data);
      const result = provider ? toProviderResponse(provider) : null;
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      if (err instanceof ConflictException) throw new TRPCError({ code: 'CONFLICT', message: err.message, cause: err });
      if (err instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: err.message, cause: err });
      if (err instanceof ForbiddenException) throw new TRPCError({ code: 'FORBIDDEN', message: err.message, cause: err });
      throw err;
    }
  }

  @Mutation({
    input: DeleteProviderSchema,
    output: DeleteProviderResponseSchema,
  })
  async deleteProvider(@Input() id: string) {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const result = await this.deleteProviderUseCase.execute(id);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      if (err instanceof ConflictException) throw new TRPCError({ code: 'CONFLICT', message: err.message, cause: err });
      if (err instanceof ForbiddenException) throw new TRPCError({ code: 'FORBIDDEN', message: err.message, cause: err });
      throw err;
    }
  }

  @Mutation({
    input: TestProviderSchema,
    output: TestProviderResponseSchema,
  })
  async testProvider(@Input() input: TestProviderInput) {
    const { id, credentialId } = typeof input === 'string' ? { id: input, credentialId: undefined } : input;
    this.logger.debug(`input=${JSON.stringify({ id, credentialId })}`);
    try {
      const result = await this.testProviderUseCase.execute(id, credentialId);
      this.logger.debug(`completed ok=${result.ok}`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    output: SyncAllModelsResultSchema,
  })
  async syncAllModels() {
    this.logger.debug(`input={}`);
    try {
      const result = await this.syncAllModelsUseCase.execute();
      const syncedAt = new Date();
      const settings = await this.getOrCreateDefaultUserSettingsUseCase.execute();
      await this.userSettingsRepository.updateSettings(settings.id, {
        lastModelsSyncAt: syncedAt,
        lastModelsSyncedCount: result.synced,
        lastModelsSyncFailedCount: result.failed.length,
      });
      this.logger.debug(`completed`);
      return { ...result, syncedAt: syncedAt.toISOString() };
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}

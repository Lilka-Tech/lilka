import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectMemoryExtractionCoordinatorService } from '../../domain/services/project-memory-extraction-coordinator.service';
import { BuildMemoryContextUseCase } from '../../domain/use-cases/build-memory-context.use-case';
import { CreateMemoryUseCase } from '../../domain/use-cases/create-memory.use-case';
import { QueryMemoriesUseCase } from '../../domain/use-cases/query-memories.use-case';
import { QueryMemoryProfilesUseCase } from '../../domain/use-cases/query-memory-profiles.use-case';
import { QueryMemoryScopeSettingsUseCase } from '../../domain/use-cases/query-memory-scope-settings.use-case';
import { UpdateMemoryUseCase } from '../../domain/use-cases/update-memory.use-case';
import { UpdateMemoryScopeSettingUseCase } from '../../domain/use-cases/update-memory-scope-setting.use-case';
import { UpsertMemoryProfileUseCase } from '../../domain/use-cases/upsert-memory-profile.use-case';
import {
  type BuildMemoryContextInput,
  BuildMemoryContextResponseSchema,
  BuildMemoryContextSchema,
  type CreateMemoryInput,
  CreateMemorySchema,
  MemoryListResponseSchema,
  MemoryProfileListResponseSchema,
  MemoryProfileResponseSchema,
  MemoryResponseSchema,
  MemoryScopeSettingListResponseSchema,
  MemoryScopeSettingResponseSchema,
  type QueryMemoriesInput,
  QueryMemoriesSchema,
  type QueryMemoryProfilesInput,
  QueryMemoryProfilesSchema,
  type QueryMemoryScopeSettingsInput,
  QueryMemoryScopeSettingsSchema,
  type RetryProjectMemoryExtractionInput,
  RetryProjectMemoryExtractionResponseSchema,
  RetryProjectMemoryExtractionSchema,
  toMemoryListResponse,
  toMemoryProfileListResponse,
  toMemoryProfileResponse,
  toMemoryResponse,
  toMemoryScopeSettingListResponse,
  toMemoryScopeSettingResponse,
  type UpdateMemoryInput,
  UpdateMemorySchema,
  type UpdateMemoryScopeSettingInput,
  UpdateMemoryScopeSettingSchema,
  type UpsertMemoryProfileInput,
  UpsertMemoryProfileSchema,
} from '../dtos/memory.dto';

@Router()
export class MemoryRouter {
  constructor(
    @InjectPinoLogger(MemoryRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryMemoryScopeSettingsUseCase: QueryMemoryScopeSettingsUseCase,
    private readonly updateMemoryScopeSettingUseCase: UpdateMemoryScopeSettingUseCase,
    private readonly queryMemoryProfilesUseCase: QueryMemoryProfilesUseCase,
    private readonly upsertMemoryProfileUseCase: UpsertMemoryProfileUseCase,
    private readonly queryMemoriesUseCase: QueryMemoriesUseCase,
    private readonly createMemoryUseCase: CreateMemoryUseCase,
    private readonly updateMemoryUseCase: UpdateMemoryUseCase,
    private readonly buildMemoryContextUseCase: BuildMemoryContextUseCase,
    private readonly projectMemoryExtraction: ProjectMemoryExtractionCoordinatorService,
  ) {}

  @Query({ input: QueryMemoryScopeSettingsSchema, output: MemoryScopeSettingListResponseSchema })
  async queryScopeSettings(@Input() input?: QueryMemoryScopeSettingsInput) {
    this.logger.info(`Querying memory scope settings ${JSON.stringify(input ?? {})}`);
    const settings = await this.queryMemoryScopeSettingsUseCase.execute(input);
    return toMemoryScopeSettingListResponse(settings);
  }

  @Query({ input: QueryMemoryProfilesSchema, output: MemoryProfileListResponseSchema })
  async queryProfiles(@Input() input?: QueryMemoryProfilesInput) {
    this.logger.info(`Querying memory profiles ${JSON.stringify(input ?? {})}`);
    const profiles = await this.queryMemoryProfilesUseCase.execute(input);
    return toMemoryProfileListResponse(profiles);
  }

  @Mutation({ input: UpsertMemoryProfileSchema, output: MemoryProfileResponseSchema })
  async upsertProfile(@Input() input: UpsertMemoryProfileInput) {
    this.logger.info(`Upserting memory profile ${JSON.stringify({ scopeType: input.scopeType, scopeId: input.scopeId })}`);
    const profile = await this.upsertMemoryProfileUseCase.execute(input);
    return toMemoryProfileResponse(profile);
  }

  @Mutation({ input: UpdateMemoryScopeSettingSchema, output: MemoryScopeSettingResponseSchema })
  async updateScopeSettings(@Input() input: UpdateMemoryScopeSettingInput) {
    this.logger.info(`Updating memory scope setting ${JSON.stringify({ scopeType: input.scopeType, scopeId: input.scopeId })}`);
    const setting = await this.updateMemoryScopeSettingUseCase.execute(input);
    return toMemoryScopeSettingResponse(setting);
  }

  @Query({ input: QueryMemoriesSchema, output: MemoryListResponseSchema })
  async queryMemories(@Input() input: QueryMemoriesInput) {
    this.logger.info(`Querying memories ${JSON.stringify({ scopeType: input.scopeType, scopeId: input.scopeId })}`);
    const memories = await this.queryMemoriesUseCase.execute(input);
    return toMemoryListResponse(memories);
  }

  @Mutation({ input: CreateMemorySchema, output: MemoryResponseSchema })
  async createMemory(@Input() input: CreateMemoryInput) {
    this.logger.info(`Creating memory ${JSON.stringify({ scopeType: input.scopeType, scopeId: input.scopeId, title: input.title })}`);
    const memory = await this.createMemoryUseCase.execute(input);
    return toMemoryResponse(memory);
  }

  @Mutation({ input: UpdateMemorySchema, output: MemoryResponseSchema })
  async updateMemory(@Input() input: UpdateMemoryInput) {
    this.logger.info(`Updating memory ${input.id}`);
    const memory = await this.updateMemoryUseCase.execute(input as Parameters<UpdateMemoryUseCase['execute']>[0]);
    return toMemoryResponse(memory);
  }

  @Query({ input: BuildMemoryContextSchema, output: BuildMemoryContextResponseSchema })
  async buildMemoryContext(@Input() input: BuildMemoryContextInput) {
    this.logger.info(`Building memory context ${JSON.stringify({ agentId: input.agentId, projectId: input.projectId })}`);
    const context = await this.buildMemoryContextUseCase.execute(input);
    return { context };
  }

  @Mutation({ input: RetryProjectMemoryExtractionSchema, output: RetryProjectMemoryExtractionResponseSchema })
  async retryProjectExtraction(@Input() input: RetryProjectMemoryExtractionInput) {
    this.logger.info(`Scheduling pending project memory extraction ${input.projectId}`);
    return { scheduledCount: await this.projectMemoryExtraction.scheduleProjectPending(input.projectId as UUID) };
  }
}

import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { BuildMemoryContextUseCase } from '../../domain/use-cases/build-memory-context.use-case';
import { CreateMemoryUseCase } from '../../domain/use-cases/create-memory.use-case';
import { QueryMemoriesUseCase } from '../../domain/use-cases/query-memories.use-case';
import { QueryMemoryScopeSettingsUseCase } from '../../domain/use-cases/query-memory-scope-settings.use-case';
import { UpdateMemoryUseCase } from '../../domain/use-cases/update-memory.use-case';
import { UpdateMemoryScopeSettingUseCase } from '../../domain/use-cases/update-memory-scope-setting.use-case';
import {
  type BuildMemoryContextInput,
  BuildMemoryContextResponseSchema,
  BuildMemoryContextSchema,
  type CreateMemoryInput,
  CreateMemorySchema,
  MemoryListResponseSchema,
  MemoryResponseSchema,
  MemoryScopeSettingListResponseSchema,
  MemoryScopeSettingResponseSchema,
  type QueryMemoriesInput,
  QueryMemoriesSchema,
  type QueryMemoryScopeSettingsInput,
  QueryMemoryScopeSettingsSchema,
  toMemoryListResponse,
  toMemoryResponse,
  toMemoryScopeSettingListResponse,
  toMemoryScopeSettingResponse,
  type UpdateMemoryInput,
  UpdateMemorySchema,
  type UpdateMemoryScopeSettingInput,
  UpdateMemoryScopeSettingSchema,
} from '../dtos/memory.dto';

@Router()
export class MemoryRouter {
  constructor(
    @InjectPinoLogger(MemoryRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryMemoryScopeSettingsUseCase: QueryMemoryScopeSettingsUseCase,
    private readonly updateMemoryScopeSettingUseCase: UpdateMemoryScopeSettingUseCase,
    private readonly queryMemoriesUseCase: QueryMemoriesUseCase,
    private readonly createMemoryUseCase: CreateMemoryUseCase,
    private readonly updateMemoryUseCase: UpdateMemoryUseCase,
    private readonly buildMemoryContextUseCase: BuildMemoryContextUseCase,
  ) {}

  @Query({ input: QueryMemoryScopeSettingsSchema, output: MemoryScopeSettingListResponseSchema })
  async queryScopeSettings(@Input() input?: QueryMemoryScopeSettingsInput) {
    this.logger.info(`Querying memory scope settings ${JSON.stringify(input ?? {})}`);
    const settings = await this.queryMemoryScopeSettingsUseCase.execute(input);
    return toMemoryScopeSettingListResponse(settings);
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
}

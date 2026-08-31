import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryRepository, type MemoryScope } from '../../domain/repositories/memory.repository';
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
  type ImportUserMemoryInput,
  ImportUserMemorySchema,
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
  UserMemorySyncResponseSchema,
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
    private readonly memoryRepository: MemoryRepository,
    private readonly getUserSettings: GetOrCreateDefaultUserSettingsUseCase,
  ) {}

  private async authoritativeScope(input: MemoryScope): Promise<MemoryScope> {
    if (input.scopeType === MemoryScopeType.USER) {
      const { activeAccountId } = await this.getUserSettings.execute();
      if (!activeAccountId) throw new ForbiddenException('Sign in to access private user memory');
      return { scopeType: MemoryScopeType.USER, scopeId: activeAccountId };
    }
    if (!input.scopeId) throw new BadRequestException('Project memory requires a project id');
    return { scopeType: MemoryScopeType.PROJECT, scopeId: input.scopeId };
  }

  private async assertCanAccess(entity: { scopeType: MemoryScopeType; scopeId?: string | null }): Promise<void> {
    if (entity.scopeType !== MemoryScopeType.USER) return;
    const expected = await this.authoritativeScope({ scopeType: MemoryScopeType.USER });
    if (entity.scopeId !== expected.scopeId) throw new ForbiddenException('This private memory belongs to another account');
  }

  private async filterAccessible<T extends { scopeType: MemoryScopeType; scopeId?: string | null }>(entities: T[]): Promise<T[]> {
    const { activeAccountId } = await this.getUserSettings.execute();
    return entities.filter((entity) => entity.scopeType === MemoryScopeType.PROJECT || (Boolean(activeAccountId) && entity.scopeId === activeAccountId));
  }

  @Query({ input: QueryMemoryScopeSettingsSchema, output: MemoryScopeSettingListResponseSchema })
  async queryScopeSettings(@Input() input?: QueryMemoryScopeSettingsInput) {
    this.logger.info(`Querying memory scope settings ${JSON.stringify(input ?? {})}`);
    const scoped = input?.scopeType ? { ...input, ...(await this.authoritativeScope(input as MemoryScope)) } : input;
    const settings = await this.filterAccessible(await this.queryMemoryScopeSettingsUseCase.execute(scoped));
    return toMemoryScopeSettingListResponse(settings);
  }

  @Query({ input: QueryMemoryProfilesSchema, output: MemoryProfileListResponseSchema })
  async queryProfiles(@Input() input?: QueryMemoryProfilesInput) {
    this.logger.info(`Querying memory profiles ${JSON.stringify(input ?? {})}`);
    const scoped = input?.scopeType ? { ...input, ...(await this.authoritativeScope(input as MemoryScope)) } : input;
    const profiles = await this.filterAccessible(await this.queryMemoryProfilesUseCase.execute(scoped));
    return toMemoryProfileListResponse(profiles);
  }

  @Mutation({ input: UpsertMemoryProfileSchema, output: MemoryProfileResponseSchema })
  async upsertProfile(@Input() input: UpsertMemoryProfileInput) {
    this.logger.info(`Upserting memory profile ${JSON.stringify({ scopeType: input.scopeType, scopeId: input.scopeId })}`);
    const profile = await this.upsertMemoryProfileUseCase.execute({ ...input, ...(await this.authoritativeScope(input)) });
    return toMemoryProfileResponse(profile);
  }

  @Mutation({ input: UpdateMemoryScopeSettingSchema, output: MemoryScopeSettingResponseSchema })
  async updateScopeSettings(@Input() input: UpdateMemoryScopeSettingInput) {
    this.logger.info(`Updating memory scope setting ${JSON.stringify({ scopeType: input.scopeType, scopeId: input.scopeId })}`);
    const setting = await this.updateMemoryScopeSettingUseCase.execute({ ...input, ...(await this.authoritativeScope(input)) });
    return toMemoryScopeSettingResponse(setting);
  }

  @Query({ input: QueryMemoriesSchema, output: MemoryListResponseSchema })
  async queryMemories(@Input() input: QueryMemoriesInput) {
    this.logger.info(`Querying memories ${JSON.stringify({ scopeType: input.scopeType, scopeId: input.scopeId })}`);
    const scoped = input.scopeType ? { ...input, ...(await this.authoritativeScope(input as MemoryScope)) } : input;
    const memories = await this.filterAccessible(await this.queryMemoriesUseCase.execute(scoped));
    return toMemoryListResponse(memories);
  }

  @Mutation({ input: CreateMemorySchema, output: MemoryResponseSchema })
  async createMemory(@Input() input: CreateMemoryInput) {
    this.logger.info(`Creating memory ${JSON.stringify({ scopeType: input.scopeType, scopeId: input.scopeId, title: input.title })}`);
    const memory = await this.createMemoryUseCase.execute({ ...input, ...(await this.authoritativeScope(input)) });
    return toMemoryResponse(memory);
  }

  @Mutation({ input: UpdateMemorySchema, output: MemoryResponseSchema })
  async updateMemory(@Input() input: UpdateMemoryInput) {
    this.logger.info(`Updating memory ${input.id}`);
    const existing = await this.memoryRepository.findMemoryById(input.id as UUID);
    if (!existing) throw new BadRequestException(`Memory not found: ${input.id}`);
    await this.assertCanAccess(existing);
    const memory = await this.updateMemoryUseCase.execute(input as Parameters<UpdateMemoryUseCase['execute']>[0]);
    return toMemoryResponse(memory);
  }

  @Query({ input: BuildMemoryContextSchema, output: BuildMemoryContextResponseSchema })
  async buildMemoryContext(@Input() input: BuildMemoryContextInput) {
    const { activeAccountId } = await this.getUserSettings.execute();
    this.logger.info(`Building memory context ${JSON.stringify({ projectId: input.projectId, hasAuthenticatedUser: Boolean(activeAccountId) })}`);
    const context = await this.buildMemoryContextUseCase.execute({ ...input, userProfileId: activeAccountId });
    return { context };
  }

  @Query({ output: UserMemorySyncResponseSchema })
  async exportUserMemory() {
    const scope = await this.authoritativeScope({ scopeType: MemoryScopeType.USER });
    const [profile, entries, setting] = await Promise.all([
      this.memoryRepository.findProfile(scope),
      this.memoryRepository.queryMemories({ ...scope }),
      this.memoryRepository.findScopeSetting(scope),
    ]);
    return {
      snapshot: {
        profile: profile ? { content: profile.content, active: profile.active, version: profile.version, source: profile.source ?? null } : null,
        entries: entries.map((entry) => ({
          ref: entry.id,
          title: entry.title,
          content: entry.content,
          tags: entry.tags ?? null,
          active: entry.active,
          source: entry.source ?? null,
          updatedAt: entry.updatedAt.toISOString(),
        })),
        scopeSetting: setting ? { enabled: setting.enabled, maxContextEntries: setting.maxContextEntries, config: setting.config ?? null } : null,
      },
    };
  }

  @Mutation({ input: ImportUserMemorySchema, output: UserMemorySyncResponseSchema })
  async importUserMemory(@Input() input: ImportUserMemoryInput) {
    const scope = await this.authoritativeScope({ scopeType: MemoryScopeType.USER });
    if (input.snapshot.profile) {
      await this.upsertMemoryProfileUseCase.execute({ ...scope, ...input.snapshot.profile, updatedBy: 'account-sync' });
    }
    for (const remote of input.snapshot.entries) {
      const candidates = await this.memoryRepository.queryMemories({ ...scope, query: remote.title, take: 20 });
      const existing = candidates.find((entry) => entry.title === remote.title && entry.source === remote.source);
      if (existing) {
        if (new Date(remote.updatedAt) > existing.updatedAt) {
          await this.updateMemoryUseCase.execute({
            id: existing.id,
            title: remote.title,
            content: remote.content,
            tags: remote.tags ?? null,
            active: remote.active,
            source: remote.source ?? 'account-sync',
            metadata: { accountSyncRef: remote.ref },
          });
        }
      } else {
        await this.createMemoryUseCase.execute({
          ...scope,
          title: remote.title,
          content: remote.content,
          tags: remote.tags ?? null,
          active: remote.active,
          source: remote.source ?? 'account-sync',
          metadata: { accountSyncRef: remote.ref },
        });
      }
    }
    if (input.snapshot.scopeSetting) await this.updateMemoryScopeSettingUseCase.execute({ ...scope, ...input.snapshot.scopeSetting });
    return this.exportUserMemory();
  }

  @Mutation({ input: RetryProjectMemoryExtractionSchema, output: RetryProjectMemoryExtractionResponseSchema })
  async retryProjectExtraction(@Input() input: RetryProjectMemoryExtractionInput) {
    this.logger.info(`Scheduling pending project memory extraction ${input.projectId}`);
    return { scheduledCount: await this.projectMemoryExtraction.scheduleProjectPending(input.projectId as UUID) };
  }
}

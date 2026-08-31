import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiPort, OAUTH_PROVIDER_ADAPTER } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { AgencyCoreModule } from '../agencies/agencies-core.module';
import { AgentsModule } from '../agents/agents.module';
import { ConversationEntity } from '../conversations/domain/entities/conversation.entity';
import { MessageEntity } from '../messages/domain/entities/message.entity';
import { OAuthConnectionsModule } from '../oauth-connections/oauth-connections.module';
import { OAuthProviderAdapter } from '../oauth-connections/outbound/adapters/oauth-provider.adapter';
import { TaskEntity } from '../tasks/domain/entities/task.entity';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { MemoryExtractionContextContract } from './domain/contracts/memory-extraction-context.contract';
import { MemoryExtractionToolSetContract } from './domain/contracts/memory-extraction-tool-set.contract';
import { MemoryManagementAiContract, MemoryManagementConfigContract } from './domain/contracts/memory-management-ai.contract';
import { SyncPushNotifierContract } from './domain/contracts/sync-push-notifier.contract';
import { MemoryEntryEntity } from './domain/entities/memory-entry.entity';
import { MemoryProfileEntity } from './domain/entities/memory-profile.entity';
import { MemoryScopeSettingEntity } from './domain/entities/memory-scope-setting.entity';
import { MemoryRepository } from './domain/repositories/memory.repository';
import { MemoryConsolidationEvaluatorService } from './domain/services/memory-consolidation-evaluator.service';
import { MemoryContextService } from './domain/services/memory-context.service';
import { MemoryExtractionEvaluatorService } from './domain/services/memory-extraction-evaluator.service';
import { ProjectMemoryExtractionCoordinatorService } from './domain/services/project-memory-extraction-coordinator.service';
import { BuildMemoryContextUseCase } from './domain/use-cases/build-memory-context.use-case';
import { CreateMemoryUseCase } from './domain/use-cases/create-memory.use-case';
import { QueryMemoriesUseCase } from './domain/use-cases/query-memories.use-case';
import { QueryMemoryProfilesUseCase } from './domain/use-cases/query-memory-profiles.use-case';
import { QueryMemoryScopeSettingsUseCase } from './domain/use-cases/query-memory-scope-settings.use-case';
import { UpdateMemoryUseCase } from './domain/use-cases/update-memory.use-case';
import { UpdateMemoryScopeSettingUseCase } from './domain/use-cases/update-memory-scope-setting.use-case';
import { UpsertMemoryProfileUseCase } from './domain/use-cases/upsert-memory-profile.use-case';
import { MemoryRouter } from './inbound/routers/memory.router';
import { MemoryRepositoryAdapter } from './outbound/adapters/memory.repository.adapter';
import { MemoryExtractionContextAdapter } from './outbound/adapters/memory-extraction-context.adapter';
import { MemoryExtractionToolSetAdapter } from './outbound/adapters/memory-extraction-tool-set.adapter';
import { MemoryManagementAiAdapter } from './outbound/adapters/memory-management-ai.adapter';
import { MemoryManagerConfigAdapter } from './outbound/adapters/memory-manager-config.adapter';
import { SyncPushNotifierNoopAdapter } from './outbound/adapters/sync-push-notifier-noop.adapter';
import { MemoryScopeV2MigrationSeed } from './outbound/seed/memory-scope-v2-migration.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([MemoryEntryEntity, MemoryProfileEntity, MemoryScopeSettingEntity, ConversationEntity, MessageEntity, TaskEntity]),
    forwardRef(() => AgentsModule),
    forwardRef(() => AgencyCoreModule),
    OAuthConnectionsModule,
    UserSettingsModule,
  ],
  providers: [
    AiPort,
    CustomOpenAiCompatibleProviderFactory,
    { provide: OAUTH_PROVIDER_ADAPTER, useClass: OAuthProviderAdapter },
    MemoryRouter,
    MemoryScopeV2MigrationSeed,
    { provide: MemoryRepository, useClass: MemoryRepositoryAdapter },
    MemoryContextService,
    MemoryConsolidationEvaluatorService,
    MemoryExtractionEvaluatorService,
    ProjectMemoryExtractionCoordinatorService,
    QueryMemoryScopeSettingsUseCase,
    UpdateMemoryScopeSettingUseCase,
    QueryMemoryProfilesUseCase,
    UpsertMemoryProfileUseCase,
    QueryMemoriesUseCase,
    CreateMemoryUseCase,
    UpdateMemoryUseCase,
    BuildMemoryContextUseCase,
    { provide: MemoryManagementConfigContract, useClass: MemoryManagerConfigAdapter },
    { provide: MemoryManagementAiContract, useClass: MemoryManagementAiAdapter },
    { provide: MemoryExtractionContextContract, useClass: MemoryExtractionContextAdapter },
    { provide: MemoryExtractionToolSetContract, useClass: MemoryExtractionToolSetAdapter },
    { provide: SyncPushNotifierContract, useClass: SyncPushNotifierNoopAdapter },
  ],
  exports: [
    MemoryRepository,
    BuildMemoryContextUseCase,
    CreateMemoryUseCase,
    UpdateMemoryUseCase,
    QueryMemoriesUseCase,
    QueryMemoryProfilesUseCase,
    UpsertMemoryProfileUseCase,
    MemoryManagementConfigContract,
    MemoryManagementAiContract,
    ProjectMemoryExtractionCoordinatorService,
  ],
})
export class MemoriesModule {}

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ModelEntity } from '../models/domain/entities/model.entity';
import { ModelsModule } from '../models/models.module';
import { ModelsSeed } from '../models/outbound/seed/models.seed';
import { OAuthConnectionsModule } from '../oauth-connections/oauth-connections.module';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { ModelSyncContract } from './domain/contracts/model-sync.contract';
import { ProviderConnectionTester } from './domain/contracts/provider-connection-tester.contract';
import { ProviderEntity } from './domain/entities/provider.entity';
import { ProvidersRepository } from './domain/repositories/providers.repository';
import { UserConfigProjectorService } from './domain/services/user-config-projector.service';
import { CreateProviderUseCase } from './domain/use-cases/create-provider.use-case';
import { DeleteProviderUseCase } from './domain/use-cases/delete-provider.use-case';
import { QueryProviderByIdUseCase } from './domain/use-cases/query-provider-by-id.use-case';
import { QueryProvidersUseCase } from './domain/use-cases/query-providers.use-case';
import { SyncAllModelsUseCase } from './domain/use-cases/sync-all-models.use-case';
import { TestProviderUseCase } from './domain/use-cases/test-provider.use-case';
import { UpdateProviderUseCase } from './domain/use-cases/update-provider.use-case';
import { ProviderRouter } from './inbound/routers/provider.router';
import { ModelSyncAdapter } from './outbound/adapters/model-sync.adapter';
import { ProvidersRepositoryAdapter } from './outbound/adapters/providers.repository.adapter';
import { LilkaFreeSeed } from './outbound/seed/lilka-free.seed';
import { ProvidersSeed } from './outbound/seed/provider.seed';
import { UserConfigSeed } from './outbound/seed/user-config.seed';

@Module({
  imports: [TypeOrmModule.forFeature([ProviderEntity, ModelEntity]), ModelsModule, OAuthConnectionsModule, UserSettingsModule],
  providers: [
    { provide: ProvidersRepository, useClass: ProvidersRepositoryAdapter },
    ProviderRouter,

    ProvidersSeed,
    UserConfigSeed,
    UserConfigProjectorService,
    LilkaFreeSeed,
    ModelSyncAdapter,
    QueryProvidersUseCase,
    QueryProviderByIdUseCase,
    CreateProviderUseCase,
    UpdateProviderUseCase,
    DeleteProviderUseCase,
    SyncAllModelsUseCase,
    TestProviderUseCase,
    {
      provide: ModelSyncContract,
      useClass: ModelSyncAdapter,
    },
    {
      provide: ProviderConnectionTester,
      useExisting: ModelsSeed,
    },
  ],
  exports: [
    ProviderConnectionTester,
    ProvidersRepository,
    QueryProvidersUseCase,
    QueryProviderByIdUseCase,
    CreateProviderUseCase,
    UpdateProviderUseCase,
    DeleteProviderUseCase,
  ],
})
export class ProvidersModule {}

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ModelsModule } from '../models/models.module';
import { ModelSyncContract } from './domain/contracts/model-sync.contract';
import { ProviderServiceContract } from './domain/contracts/provider-service.contract';
import { ProviderEntity } from './domain/entities/provider.entity';
import { ProvidersRepository } from './domain/repositories/providers.repository';
import { ProviderService } from './domain/services/provider.service';
import { CreateProviderUseCase } from './domain/use-cases/create-provider.use-case';
import { DeleteProviderUseCase } from './domain/use-cases/delete-provider.use-case';
import { QueryProviderByIdUseCase } from './domain/use-cases/query-provider-by-id.use-case';
import { QueryProvidersUseCase } from './domain/use-cases/query-providers.use-case';
import { SyncAllModelsUseCase } from './domain/use-cases/sync-all-models.use-case';
import { UpdateProviderUseCase } from './domain/use-cases/update-provider.use-case';
import { ProviderFormatter } from './inbound/formatters/provider.formatter';
import { ProviderRouter } from './inbound/routers/provider.router';
import { ModelSyncAdapter } from './outbound/adapters/model-sync.adapter';
import { ProviderAdapter } from './outbound/adapters/provider.adapter';
import { ProvidersSeed } from './outbound/seed/provider.seed';

@Module({
  imports: [TypeOrmModule.forFeature([ProviderEntity]), ModelsModule],
  providers: [
    ProvidersRepository,
    ProviderRouter,
    ProviderService,
    ProviderFormatter,
    ProvidersSeed,
    ProviderAdapter,
    ModelSyncAdapter,
    QueryProvidersUseCase,
    QueryProviderByIdUseCase,
    CreateProviderUseCase,
    UpdateProviderUseCase,
    DeleteProviderUseCase,
    SyncAllModelsUseCase,
    {
      provide: ModelSyncContract,
      useClass: ModelSyncAdapter,
    },
    {
      provide: ProviderServiceContract,
      useClass: ProviderAdapter,
    },
  ],
  exports: [
    ProviderService,
    ProviderServiceContract,
    QueryProvidersUseCase,
    QueryProviderByIdUseCase,
    CreateProviderUseCase,
    UpdateProviderUseCase,
    DeleteProviderUseCase,
    SyncAllModelsUseCase,
  ],
})
export class ProvidersModule {}

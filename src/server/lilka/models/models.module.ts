import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RetryHelper } from '@/server/shared/domain/helpers/retry.helper';
import { StringHelper } from '@/server/shared/domain/helpers/string.helper';
import { ModelServiceContract } from './domain/contracts/model-service.contract';
import { ModelEntity } from './domain/entities/model.entity';
import { ModelsRepository } from './domain/repositories/models.repository';
import { BulkUpdateCapabilitiesUseCase } from './domain/use-cases/bulk-update-capabilities.use-case';
import { CreateModelUseCase } from './domain/use-cases/create-model.use-case';
import { DeleteModelUseCase } from './domain/use-cases/delete-model.use-case';
import { QueryModelByIdUseCase } from './domain/use-cases/query-model-by-id.use-case';
import { QueryModelsUseCase } from './domain/use-cases/query-models.use-case';
import { QueryModelsByIdsUseCase } from './domain/use-cases/query-models-by-ids.use-case';
import { QueryModelsByProviderUseCase } from './domain/use-cases/query-models-by-provider.use-case';
import { SyncProviderModelsUseCase } from './domain/use-cases/sync-provider-models.use-case';
import { UpdateCapabilitiesUseCase } from './domain/use-cases/update-capabilities.use-case';
import { UpdateModelUseCase } from './domain/use-cases/update-model.use-case';
import { ModelFormatter } from './inbound/formatters/model.formatter';
import { ModelRouter } from './inbound/routers/model.router';
import { ModelAdapter } from './outbound/adapters/model.adapter';
import { ModelCapabilitySeed } from './outbound/seed/model-capability.seed';
import { ModelsSeed } from './outbound/seed/models.seed';

@Module({
  imports: [TypeOrmModule.forFeature([ModelEntity])],
  providers: [
    ModelsRepository,
    ModelRouter,
    QueryModelsUseCase,
    QueryModelByIdUseCase,
    QueryModelsByProviderUseCase,
    QueryModelsByIdsUseCase,
    CreateModelUseCase,
    UpdateModelUseCase,
    DeleteModelUseCase,
    UpdateCapabilitiesUseCase,
    BulkUpdateCapabilitiesUseCase,
    SyncProviderModelsUseCase,
    ModelFormatter,
    ModelsSeed,
    ModelCapabilitySeed,
    ModelAdapter,
    StringHelper,
    RetryHelper,
    {
      provide: ModelServiceContract,
      useClass: ModelAdapter,
    },
  ],
  exports: [
    ModelServiceContract,
    ModelsSeed,
    ModelCapabilitySeed,
    QueryModelsUseCase,
    QueryModelByIdUseCase,
    QueryModelsByProviderUseCase,
    QueryModelsByIdsUseCase,
    CreateModelUseCase,
    UpdateModelUseCase,
    DeleteModelUseCase,
    UpdateCapabilitiesUseCase,
    BulkUpdateCapabilitiesUseCase,
    SyncProviderModelsUseCase,
  ],
})
export class ModelsModule {}

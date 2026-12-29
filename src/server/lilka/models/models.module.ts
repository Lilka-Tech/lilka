import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LocalOnnxInferenceContract } from '@/server/shared/contracts/local-onnx-inference.contract';
import { OAuthConnectionsModule } from '../oauth-connections/oauth-connections.module';
import { ProviderEntity } from '../providers/domain/entities/provider.entity';
import { LocalModelManagerService } from './application/services/local-model-manager.service';
import { LocalOnnxRuntimeService } from './application/services/local-onnx-runtime.service';
import { ModelEntity } from './domain/entities/model.entity';
import { ModelsRepository } from './domain/repositories/models.repository';
import { CustomModelService } from './domain/services/custom-model.service';
import { BulkUpdateCapabilitiesUseCase } from './domain/use-cases/bulk-update-capabilities.use-case';
import { CreateModelUseCase } from './domain/use-cases/create-model.use-case';
import { DeleteModelUseCase } from './domain/use-cases/delete-model.use-case';
import { EstimateCostUseCase } from './domain/use-cases/estimate-cost.use-case';
import { QueryAiUsageUseCase } from './domain/use-cases/query-ai-usage.use-case';
import { QueryModelByIdUseCase } from './domain/use-cases/query-model-by-id.use-case';
import { QueryModelsUseCase } from './domain/use-cases/query-models.use-case';
import { QueryModelsByIdsUseCase } from './domain/use-cases/query-models-by-ids.use-case';
import { QueryModelsByProviderUseCase } from './domain/use-cases/query-models-by-provider.use-case';
import { SyncProviderModelsUseCase } from './domain/use-cases/sync-provider-models.use-case';
import { UpdateCapabilitiesUseCase } from './domain/use-cases/update-capabilities.use-case';
import { UpdateModelUseCase } from './domain/use-cases/update-model.use-case';
import { ModelRouter } from './inbound/routers/model.router';
import { ModelsRepositoryAdapter } from './outbound/adapters/models.repository.adapter';
import { ModelCapabilitySeed } from './outbound/seed/model-capability.seed';
import { ModelsSeed } from './outbound/seed/models.seed';

@Module({
  imports: [TypeOrmModule.forFeature([ModelEntity, ProviderEntity]), OAuthConnectionsModule],
  providers: [
    ModelRouter,
    CustomModelService,
    { provide: ModelsRepository, useClass: ModelsRepositoryAdapter },
    QueryModelsUseCase,
    QueryModelByIdUseCase,
    QueryAiUsageUseCase,
    QueryModelsByProviderUseCase,
    QueryModelsByIdsUseCase,
    CreateModelUseCase,
    UpdateModelUseCase,
    DeleteModelUseCase,
    UpdateCapabilitiesUseCase,
    BulkUpdateCapabilitiesUseCase,
    SyncProviderModelsUseCase,
    EstimateCostUseCase,
    ModelsSeed,
    ModelCapabilitySeed,
    LocalOnnxRuntimeService,
    { provide: LocalOnnxInferenceContract, useExisting: LocalOnnxRuntimeService },
    LocalModelManagerService,
  ],
  exports: [
    CreateModelUseCase,
    DeleteModelUseCase,
    ModelsSeed,
    ModelCapabilitySeed,
    ModelsRepository,
    QueryModelsUseCase,
    QueryModelsByIdsUseCase,
    QueryModelsByProviderUseCase,
    SyncProviderModelsUseCase,
    UpdateModelUseCase,
    LocalOnnxInferenceContract,
    LocalModelManagerService,
  ],
})
export class ModelsModule {}

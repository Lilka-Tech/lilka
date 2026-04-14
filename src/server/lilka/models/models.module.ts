import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RetryHelper } from '@/server/shared/domain/helpers/retry.helper';
import { StringHelper } from '@/server/shared/domain/helpers/string.helper';
import { ModelServiceContract } from './domain/contracts/model-service.contract';
import { ModelEntity } from './domain/entities/model.entity';
import { ModelsRepository } from './domain/repositories/models.repository';
import { ModelService } from './domain/services/model.service';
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
    ModelService,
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
  exports: [ModelService, ModelServiceContract, ModelsSeed, ModelCapabilitySeed],
})
export class ModelsModule {}

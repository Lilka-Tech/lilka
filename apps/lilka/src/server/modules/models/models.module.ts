import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ModelEntity } from './domain/entities/model.entity';
import { ModelService } from './domain/services/model.service';
import { ModelRouter } from './inbound/routers/model.router';
import { ModelsSeed } from './outbound/seed/models.seed';

@Module({
  imports: [TypeOrmModule.forFeature([ModelEntity])],
  providers: [ModelRouter, ModelService, ModelsSeed],
  exports: [ModelService, ModelsSeed],
})
export class ModelsModule {}

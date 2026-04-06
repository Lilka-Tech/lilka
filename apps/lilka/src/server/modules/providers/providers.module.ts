import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ModelsModule } from '../models/models.module';
import { ProviderEntity } from './domain/entities/provider.entity';
import { ProviderService } from './domain/services/provider.service';
import { ProviderRouter } from './inbound/routers/provider.router';
import { ProvidersSeed } from './outbound/seed/provider.seed';

@Module({
  imports: [TypeOrmModule.forFeature([ProviderEntity]), ModelsModule],
  providers: [ProviderRouter, ProviderService, ProvidersSeed],
  exports: [ProviderService],
})
export class ProvidersModule {}

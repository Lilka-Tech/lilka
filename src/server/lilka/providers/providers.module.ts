import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ModelsModule } from '../models/models.module';
import { ProviderServiceContract } from './domain/contracts/provider-service.contract';
import { ProviderEntity } from './domain/entities/provider.entity';
import { ProvidersRepository } from './domain/repositories/providers.repository';
import { ProviderService } from './domain/services/provider.service';
import { ProviderFormatter } from './inbound/formatters/provider.formatter';
import { ProviderRouter } from './inbound/routers/provider.router';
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
    {
      provide: ProviderServiceContract,
      useClass: ProviderAdapter,
    },
  ],
  exports: [ProviderService, ProviderServiceContract],
})
export class ProvidersModule {}

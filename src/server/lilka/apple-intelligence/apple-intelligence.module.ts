import { Module } from '@nestjs/common';
import { ModelsModule } from '../models/models.module';
import { ProvidersModule } from '../providers/providers.module';
import { ApfelAvailabilityGuard } from './domain/services/apfel-availability-guard.service';
import { ApfelInstaller } from './domain/services/apfel-installer.service';
import { ApfelPortFinder } from './domain/services/apfel-port-finder.service';
import { ApfelProcessManager } from './domain/services/apfel-process-manager.service';
import { QueryAppleIntelligenceStatusUseCase } from './domain/use-cases/query-apple-intelligence-status.use-case';
import { AppleIntelligenceRouter } from './inbound/routers/apple-intelligence.router';
import { AppleIntelligenceSeed } from './outbound/seed/apple-intelligence.seed';

@Module({
  imports: [ProvidersModule, ModelsModule],
  providers: [
    ApfelPortFinder,
    ApfelInstaller,
    ApfelProcessManager,
    ApfelAvailabilityGuard,
    AppleIntelligenceSeed,
    QueryAppleIntelligenceStatusUseCase,
    AppleIntelligenceRouter,
  ],
  exports: [ApfelProcessManager],
})
export class AppleIntelligenceModule {}

import { Module } from '@nestjs/common';
import { ModelsModule } from '../models/models.module';
import { ProvidersModule } from '../providers/providers.module';
import { ApfelAvailabilityGuard } from './domain/services/apfel-availability-guard.service';
import { ApfelInstaller } from './domain/services/apfel-installer.service';
import { ApfelPortFinder } from './domain/services/apfel-port-finder.service';
import { ApfelProcessManager } from './domain/services/apfel-process-manager.service';
import { AppleIntelligenceSeed } from './outbound/seed/apple-intelligence.seed';

@Module({
  imports: [ProvidersModule, ModelsModule],
  providers: [ApfelPortFinder, ApfelInstaller, ApfelProcessManager, ApfelAvailabilityGuard, AppleIntelligenceSeed],
  exports: [ApfelProcessManager],
})
export class AppleIntelligenceModule {}

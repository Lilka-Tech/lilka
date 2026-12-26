import { Module } from '@nestjs/common';
import { ProvidersModule } from '@/server/lilka/providers/providers.module';
import { FreeSetupOrchestrator } from './domain/services/free-setup-orchestrator.service';
import { FreeSetupRouter } from './inbound/routers/free-setup.router';

/**
 * Exposes the "Configurar Lilka Free" wizard for the 22 curated remote HTTP
 * free API providers.
 */
@Module({
  imports: [ProvidersModule],
  providers: [FreeSetupOrchestrator, FreeSetupRouter],
})
export class FreeSetupModule {}

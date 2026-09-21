import { Module } from '@nestjs/common';
import { AcpsModule } from '@/server/lilka/acps/acps.module';
import { OAuthConnectionsModule } from '@/server/lilka/oauth-connections/oauth-connections.module';
import { ProvidersModule } from '@/server/lilka/providers/providers.module';
import { FreeSetupOrchestrator } from './domain/services/free-setup-orchestrator.service';
import { FreeSetupRouter } from './inbound/routers/free-setup.router';

/**
 * Composes the existing provider/OAuth/ACP capabilities into the single
 * "Configurar Lilka Free" wizard surface. It is a leaf module: nothing imports
 * it back, so pulling in AcpsModule (which reaches Messages -> CognitiveRuntime)
 * introduces no dependency cycle.
 */
@Module({
  imports: [ProvidersModule, OAuthConnectionsModule, AcpsModule],
  providers: [FreeSetupOrchestrator, FreeSetupRouter],
  exports: [FreeSetupOrchestrator],
})
export class FreeSetupModule {}

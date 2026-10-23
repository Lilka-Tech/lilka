import { Module } from '@nestjs/common';
import { OAuthConnectionsModule } from '@/server/lilka/oauth-connections/oauth-connections.module';
import { OAuthProviderAdapter } from '@/server/lilka/oauth-connections/outbound/adapters/oauth-provider.adapter';
import { AiPort, OAUTH_PROVIDER_ADAPTER, ROUTER_MODEL_RESOLVER } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { RouterModelFactory } from './domain/services/router-model.factory';
import { ModelsModule } from './models.module';

/** Exposes configured model providers as Engine adapters. */
@Module({
  imports: [OAuthConnectionsModule, ModelsModule],
  providers: [
    AiPort,
    RouterModelFactory,
    { provide: ROUTER_MODEL_RESOLVER, useExisting: RouterModelFactory },
    CustomOpenAiCompatibleProviderFactory,
    { provide: OAUTH_PROVIDER_ADAPTER, useExisting: OAuthProviderAdapter },
  ],
  exports: [AiPort],
})
export class ModelEnginesModule {}

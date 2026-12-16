import { Module } from '@nestjs/common';
import { OAuthConnectionsModule } from '@/server/lilka/oauth-connections/oauth-connections.module';
import { OAuthProviderAdapter } from '@/server/lilka/oauth-connections/outbound/adapters/oauth-provider.adapter';
import { SecretsModule } from '@/server/lilka/secrets/secrets.module';
import { DotAgentsSdkSyncService } from '@/server/shared/dotagents';
import { AiPort, OAUTH_PROVIDER_ADAPTER, ROUTER_MODEL_RESOLVER } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { DotAgentsRuntimeContextFactory } from './application/services/dotagents-runtime-context.factory';
import { RouterModelFactory } from './domain/services/router-model.factory';
import { ModelsModule } from './models.module';

/** Exposes configured model providers as Engine adapters and unified DotAgents runtime context. */
@Module({
  imports: [OAuthConnectionsModule, ModelsModule, SecretsModule],
  providers: [
    AiPort,
    RouterModelFactory,
    { provide: ROUTER_MODEL_RESOLVER, useExisting: RouterModelFactory },
    CustomOpenAiCompatibleProviderFactory,
    { provide: OAUTH_PROVIDER_ADAPTER, useExisting: OAuthProviderAdapter },
    DotAgentsSdkSyncService,
    DotAgentsRuntimeContextFactory,
  ],
  exports: [AiPort, DotAgentsSdkSyncService, DotAgentsRuntimeContextFactory],
})
export class ModelEnginesModule {}

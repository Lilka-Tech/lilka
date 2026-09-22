import { Module } from '@nestjs/common';
import { OAuthConnectionsModule } from '@/server/lilka/oauth-connections/oauth-connections.module';
import { OAuthProviderAdapter } from '@/server/lilka/oauth-connections/outbound/adapters/oauth-provider.adapter';
import { AiPort, OAUTH_PROVIDER_ADAPTER } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';

/** Exposes configured model providers as Engine adapters. */
@Module({
  imports: [OAuthConnectionsModule],
  providers: [AiPort, CustomOpenAiCompatibleProviderFactory, { provide: OAUTH_PROVIDER_ADAPTER, useExisting: OAuthProviderAdapter }],
  exports: [AiPort],
})
export class ModelEnginesModule {}

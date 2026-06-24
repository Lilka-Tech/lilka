import { Module } from '@nestjs/common';
import { AiPort, OAUTH_PROVIDER_ADAPTER } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { ModelsModule } from '../models/models.module';
import { OAuthConnectionsModule } from '../oauth-connections/oauth-connections.module';
import { OAuthProviderAdapter } from '../oauth-connections/outbound/adapters/oauth-provider.adapter';
import { PlaygroundRouter } from './playground.router';
import { PlaygroundService } from './playground.service';

@Module({
  imports: [ModelsModule, OAuthConnectionsModule],
  providers: [
    AiPort,
    CustomOpenAiCompatibleProviderFactory,
    { provide: OAUTH_PROVIDER_ADAPTER, useClass: OAuthProviderAdapter },
    PlaygroundRouter,
    PlaygroundService,
  ],
})
export class PlaygroundModule {}

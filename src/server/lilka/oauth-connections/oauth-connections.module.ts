import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OAuthConnectionEntity } from './domain/entities/oauth-connection.entity';
import { OAuthConnectionsRepository } from './domain/repositories/oauth-connections.repository';
import { GitHubCopilotRuntimeService } from './domain/services/github-copilot-runtime.service';
import { OAuthFlowService } from './domain/services/oauth-flow.service';
import { OAuthModelDiscoveryService } from './domain/services/oauth-model-discovery.service';
import { OAuthTokenRefreshService } from './domain/services/oauth-token-refresh.service';
import { ConnectOAuthUseCase } from './domain/use-cases/connect-oauth.use-case';
import { DisconnectOAuthUseCase } from './domain/use-cases/disconnect-oauth.use-case';
import { OAuthConnectionFormatter } from './inbound/formatters/oauth-connection.formatter';
import { OAuthConnectionRouter } from './inbound/routers/oauth-connection.router';
import { OAuthConnectionsRepositoryAdapter } from './outbound/adapters/oauth-connections.repository.adapter';
import { OAuthProviderAdapter } from './outbound/adapters/oauth-provider.adapter';
import { OAuthConnectionSchemaMigrationSeed } from './outbound/seed/oauth-connection-schema-migration.seed';

@Module({
  imports: [TypeOrmModule.forFeature([OAuthConnectionEntity])],
  providers: [
    {
      provide: OAuthConnectionsRepository,
      useClass: OAuthConnectionsRepositoryAdapter,
    },
    OAuthFlowService,
    OAuthTokenRefreshService,
    OAuthModelDiscoveryService,
    ConnectOAuthUseCase,
    DisconnectOAuthUseCase,
    OAuthConnectionFormatter,
    OAuthConnectionRouter,
    OAuthProviderAdapter,
    GitHubCopilotRuntimeService,
    OAuthConnectionSchemaMigrationSeed,
  ],
  exports: [
    OAuthProviderAdapter,
    OAuthConnectionsRepository,
    OAuthTokenRefreshService,
    OAuthModelDiscoveryService,
    GitHubCopilotRuntimeService,
    ConnectOAuthUseCase,
  ],
})
export class OAuthConnectionsModule {}

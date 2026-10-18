import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { listLlmSubscriptionOAuthProviders } from '../../domain/config/oauth-providers.config';
import { OAuthConnectionsRepository } from '../../domain/repositories/oauth-connections.repository';
import { ConnectOAuthUseCase } from '../../domain/use-cases/connect-oauth.use-case';
import { DisconnectOAuthUseCase } from '../../domain/use-cases/disconnect-oauth.use-case';
import {
  CompleteOAuthFlowResponseSchema,
  CompleteOAuthFlowSchema,
  DisconnectOAuthSchema,
  InitOAuthFlowResponseSchema,
  InitOAuthFlowSchema,
  OAuthConnectionListSchema,
  OAuthSupportedProvidersSchema,
} from '../dtos/oauth-connection.dto';
import { OAuthConnectionFormatter } from '../formatters/oauth-connection.formatter';

@Router()
export class OAuthConnectionRouter {
  constructor(
    @InjectPinoLogger(OAuthConnectionRouter.name)
    private readonly logger: PinoLogger,
    private readonly connectUseCase: ConnectOAuthUseCase,
    private readonly disconnectUseCase: DisconnectOAuthUseCase,
    private readonly repo: OAuthConnectionsRepository,
    private readonly formatter: OAuthConnectionFormatter,
  ) {}

  @Query({ output: OAuthSupportedProvidersSchema })
  async oauthSupportedProviders() {
    return listLlmSubscriptionOAuthProviders().map((c) => ({
      name: c.name.replace('-account', ''),
      displayName: c.displayName,
    }));
  }

  @Query({ output: OAuthConnectionListSchema })
  async oauthConnections() {
    const connections = await this.repo.findAll();
    return connections.map((connection) => this.formatter.toConnectionResponse(connection));
  }

  @Mutation({ input: InitOAuthFlowSchema, output: InitOAuthFlowResponseSchema })
  async initOAuthFlow(@Input() providerName: string) {
    this.logger.info(`Initiating OAuth flow for ${providerName}`);
    return this.connectUseCase.initiate(providerName);
  }

  @Mutation({ input: CompleteOAuthFlowSchema, output: CompleteOAuthFlowResponseSchema })
  async completeOAuthFlow(@Input() providerName: string) {
    this.logger.info(`Completing OAuth flow for ${providerName}`);
    const result = await this.connectUseCase.completeFlow(providerName);
    return { email: result.email ?? null, models: result.models };
  }

  @Mutation({ input: InitOAuthFlowSchema })
  async cancelOAuthFlow(@Input() providerName: string) {
    this.connectUseCase.cancel(providerName);
    return { success: true };
  }

  @Mutation({ input: DisconnectOAuthSchema })
  async disconnectOAuth(@Input() connectionId: string) {
    this.logger.info(`Disconnecting OAuth connection ${connectionId}`);
    await this.disconnectUseCase.execute(connectionId);
    return { success: true };
  }
}

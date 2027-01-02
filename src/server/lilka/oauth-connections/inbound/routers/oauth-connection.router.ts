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
  type InitOAuthFlowInput,
  InitOAuthFlowResponseSchema,
  InitOAuthFlowSchema,
  OAuthConnectionListSchema,
  OAuthConnectionResponseSchema,
  OAuthSupportedProvidersSchema,
  SetDefaultOAuthConnectionSchema,
  UpdateOAuthConnectionLabelSchema,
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
      supportsMultipleAccounts: c.strategy === 'authorization_code_pkce',
    }));
  }

  @Query({ output: OAuthConnectionListSchema })
  async oauthConnections() {
    const connections = await this.repo.findAll();
    return connections.map((connection) => this.formatter.toConnectionResponse(connection));
  }

  @Mutation({ input: InitOAuthFlowSchema, output: InitOAuthFlowResponseSchema })
  async initOAuthFlow(@Input() input: InitOAuthFlowInput) {
    const providerName = typeof input === 'string' ? input : input.providerName;
    const options =
      typeof input === 'string'
        ? undefined
        : {
            mode: input.mode,
            replaceConnectionId: input.replaceConnectionId,
            label: input.label,
          };
    this.logger.info(`Initiating OAuth flow for ${providerName}${options?.mode ? ` (${options.mode})` : ''}`);
    return this.connectUseCase.initiate(providerName, options);
  }

  @Mutation({ input: CompleteOAuthFlowSchema, output: CompleteOAuthFlowResponseSchema })
  async completeOAuthFlow(@Input() providerName: string) {
    this.logger.info(`Completing OAuth flow for ${providerName}`);
    const result = await this.connectUseCase.completeFlow(providerName);
    return { connectionId: result.connectionId ?? null, email: result.email ?? null, models: result.models };
  }

  @Mutation({ input: InitOAuthFlowSchema })
  async cancelOAuthFlow(@Input() input: InitOAuthFlowInput) {
    const providerName = typeof input === 'string' ? input : input.providerName;
    this.connectUseCase.cancel(providerName);
    return { success: true };
  }

  @Mutation({ input: UpdateOAuthConnectionLabelSchema, output: OAuthConnectionResponseSchema.nullable() })
  async updateOAuthConnectionLabel(@Input() input: { connectionId: string; label: string | null }) {
    const updated = await this.repo.updateLabel(input.connectionId, input.label);
    return updated ? this.formatter.toConnectionResponse(updated) : null;
  }

  @Mutation({ input: SetDefaultOAuthConnectionSchema, output: OAuthConnectionResponseSchema.nullable() })
  async setDefaultOAuthConnection(@Input() input: { connectionId: string }) {
    const updated = await this.repo.setDefault(input.connectionId);
    return updated ? this.formatter.toConnectionResponse(updated) : null;
  }

  @Mutation({ input: DisconnectOAuthSchema })
  async disconnectOAuth(@Input() connectionId: string) {
    this.logger.info(`Disconnecting OAuth connection ${connectionId}`);
    await this.disconnectUseCase.execute(connectionId);
    return { success: true };
  }
}

import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { OAuthConnectionsRepository } from '../repositories/oauth-connections.repository';
import { OAuthFlowService } from '../services/oauth-flow.service';
import { OAuthModelDiscoveryService } from '../services/oauth-model-discovery.service';
import { getOAuthConfig } from '../config/oauth-providers.config';

@Injectable()
export class ConnectOAuthUseCase {
  constructor(
    @InjectPinoLogger(ConnectOAuthUseCase.name)
    private readonly logger: PinoLogger,
    private readonly flowService: OAuthFlowService,
    private readonly repo: OAuthConnectionsRepository,
    private readonly modelDiscovery: OAuthModelDiscoveryService,
  ) {}

  async initiate(providerName: string): Promise<{ authUrl: string }> {
    const config = getOAuthConfig(providerName);
    if (!config) throw new Error(`OAuth not supported for provider: ${providerName}`);
    return this.flowService.initiateFlow(providerName);
  }

  async completeFlow(providerName: string): Promise<{ email?: string; models: Array<{ id: string; name: string }> }> {
    const config = getOAuthConfig(providerName);
    if (!config) throw new Error(`OAuth not supported for provider: ${providerName}`);

    const tokens = await this.flowService.waitForCallback();
    const userInfo = this.extractUserInfo(tokens.idToken);
    const expiresAt = tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000) : undefined;

    // Upsert: remove existing connection for same provider
    const existing = await this.repo.findByProvider(config.name);
    if (existing) await this.repo.delete(existing.id);

    const connection = await this.repo.create({
      providerName: config.name,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenExpiresAt: expiresAt,
      userEmail: userInfo.email,
      userName: userInfo.name,
    });

    const models = await this.modelDiscovery.discoverModels(connection);
    this.logger.info(`OAuth connected: ${config.name} (${userInfo.email}), ${models.length} models`);
    return { email: connection.userEmail, models };
  }

  private extractUserInfo(idToken?: string): { email?: string; name?: string } {
    if (!idToken) return {};
    try {
      const payload = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString());
      return { email: payload.email, name: payload.name };
    } catch {
      return {};
    }
  }
}

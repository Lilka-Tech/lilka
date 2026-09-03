import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { getOAuthConfig } from '../config/oauth-providers.config';
import type { OAuthConnectionEntity } from '../entities/oauth-connection.entity';
import { OAuthConnectionsRepository } from '../repositories/oauth-connections.repository';

@Injectable()
export class OAuthTokenRefreshService {
  constructor(
    @InjectPinoLogger(OAuthTokenRefreshService.name)
    private readonly logger: PinoLogger,
    private readonly repo: OAuthConnectionsRepository,
  ) {}

  async getValidToken(connection: OAuthConnectionEntity): Promise<string> {
    if (connection.credentialSource === 'official_local_runtime') {
      throw new Error(`OAuth tokens for ${connection.providerName} are managed by the official local runtime.`);
    }
    if (!connection.accessToken || !connection.refreshToken) throw new Error(`OAuth credentials are missing for ${connection.providerName}.`);
    if (!this.isExpired(connection)) return connection.accessToken;

    this.logger.info(`Token expired for ${connection.providerName}, refreshing...`);
    try {
      const tokens = await this.refreshTokens(connection);
      const expiresAt = tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000) : undefined;
      await this.repo.updateTokens(connection.id, tokens.accessToken, tokens.refreshToken, expiresAt, tokens.idToken);
      return tokens.accessToken;
    } catch (err) {
      this.logger.error(`Refresh failed for ${connection.providerName}: ${err}`);
      await this.repo.updateStatus(connection.id, 'requires_reauth');
      throw new Error(`OAuth token refresh failed. Please reconnect your ${connection.providerName} account.`);
    }
  }

  private isExpired(connection: OAuthConnectionEntity): boolean {
    if (!connection.tokenExpiresAt) return false;
    return new Date(connection.tokenExpiresAt).getTime() <= Date.now() + 60_000;
  }

  private async refreshTokens(connection: OAuthConnectionEntity) {
    if (!connection.refreshToken) throw new Error(`Refresh token is missing for ${connection.providerName}`);
    const config = getOAuthConfig(connection.providerName.replace('-account', ''));
    if (!config) throw new Error(`No OAuth config for ${connection.providerName}`);

    const body = new URLSearchParams([
      ['grant_type', 'refresh_token'],
      ['refresh_token', connection.refreshToken],
      ['client_id', config.clientId],
    ]);

    const response = await fetch(config.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!response.ok) {
      throw new Error(`Refresh failed (${response.status})`);
    }

    const data = (await response.json()) as Record<string, unknown>;
    return {
      accessToken: data.access_token as string,
      refreshToken: (data.refresh_token as string) || connection.refreshToken,
      idToken: data.id_token as string | undefined,
      expiresIn: data.expires_in as number | undefined,
    };
  }
}

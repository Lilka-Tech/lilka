import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { getOAuthConfig } from '../config/oauth-providers.config';
import type { OAuthConnectionEntity } from '../entities/oauth-connection.entity';
import { OAuthConnectionsRepository } from '../repositories/oauth-connections.repository';

@Injectable()
export class OAuthTokenRefreshService {
  private readonly pending = new Map<string, Promise<string>>();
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

    const key = `${connection.id}:${connection.updatedAt.getTime()}`;
    const existing = this.pending.get(key);
    if (existing) return existing;
    const pending = this.refreshCandidate(connection);
    this.pending.set(key, pending);
    try {
      return await pending;
    } finally {
      if (this.pending.get(key) === pending) this.pending.delete(key);
    }
  }

  private async refreshCandidate(connection: OAuthConnectionEntity): Promise<string> {
    this.logger.info(`Refreshing OAuth connection for ${connection.providerName}`);
    let tokens: Awaited<ReturnType<OAuthTokenRefreshService['refreshTokens']>>;
    try {
      tokens = await this.refreshTokens(connection);
    } catch (error) {
      // Transient failures do not establish revoked credentials. Never log remote bodies.
      if (error instanceof OAuthRefreshRejected) await this.repo.updateStatusIfUnchanged(connection.id, connection.updatedAt, 'requires_reauth');
      throw new Error('OAuth token refresh failed. Retry or reconnect the account.');
    }
    const expiresAt = tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000) : connection.tokenExpiresAt;
    await this.repo.promote(
      {
        providerName: connection.providerName,
        credentialSource: connection.credentialSource,
        userEmail: connection.userEmail,
        userName: connection.userName,
        label: connection.label,
        isDefault: connection.isDefault,
        accountPlan: connection.accountPlan,
        accountId: connection.accountId,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        idToken: tokens.idToken ?? connection.idToken,
        tokenExpiresAt: expiresAt,
      },
      { id: connection.id, updatedAt: connection.updatedAt },
    );
    return tokens.accessToken;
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
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      if (response.status === 401 || response.status === 403 || response.status === 400) {
        const error = (await response.json().catch(() => null)) as { error?: string } | null;
        if (response.status !== 400 || error?.error === 'invalid_grant') throw new OAuthRefreshRejected();
      }
      throw new Error('OAuth refresh temporarily unavailable');
    }

    const data = (await response.json()) as Record<string, unknown>;
    if (
      typeof data.access_token !== 'string' ||
      !data.access_token ||
      (data.refresh_token !== undefined && (typeof data.refresh_token !== 'string' || !data.refresh_token))
    )
      throw new Error('Invalid OAuth refresh response');
    if (data.expires_in !== undefined && (typeof data.expires_in !== 'number' || !Number.isFinite(data.expires_in) || data.expires_in <= 0))
      throw new Error('Invalid token expiry');
    if (data.id_token !== undefined && typeof data.id_token !== 'string') throw new Error('Invalid identity token');
    return {
      accessToken: data.access_token as string,
      refreshToken: (data.refresh_token as string) || connection.refreshToken,
      idToken: data.id_token as string | undefined,
      expiresIn: data.expires_in as number | undefined,
    };
  }
}

class OAuthRefreshRejected extends Error {}

// nestjs-doctor-ignore-file performance/no-unused-providers
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { getOAuthConfig } from '../config/oauth-providers.config';
import { OAuthConnectionEntity } from '../entities/oauth-connection.entity';
import { OAuthConnectionsRepository } from '../repositories/oauth-connections.repository';
import { GitHubCopilotRuntimeService } from '../services/github-copilot-runtime.service';
import { OAuthFlowService } from '../services/oauth-flow.service';
import { OAuthModelDiscoveryService } from '../services/oauth-model-discovery.service';

export type ConnectOAuthInitiateOptions = {
  mode?: 'add' | 'replace';
  replaceConnectionId?: string;
  label?: string;
};

type PendingConnectMetadata = {
  mode: 'add' | 'replace';
  label?: string;
  previous: Pick<OAuthConnectionEntity, 'id' | 'updatedAt'> | null;
};

@Injectable()
export class ConnectOAuthUseCase {
  private readonly revisions = new Map<string, symbol>();
  private readonly snapshots = new Map<string, PendingConnectMetadata>();
  private readonly completing = new Set<symbol>();
  constructor(
    @InjectPinoLogger(ConnectOAuthUseCase.name)
    private readonly logger: PinoLogger,
    private readonly flowService: OAuthFlowService,
    private readonly repo: OAuthConnectionsRepository,
    private readonly modelDiscovery: OAuthModelDiscoveryService,
    private readonly githubCopilotRuntime: GitHubCopilotRuntimeService,
  ) {}

  async initiate(providerName: string, options?: ConnectOAuthInitiateOptions): Promise<{ authUrl: string | null; externalBrowserOpened: boolean }> {
    const config = getOAuthConfig(providerName);
    if (!config) throw new Error(`OAuth not supported for provider: ${providerName}`);
    const revision = Symbol(config.name);
    this.revisions.set(config.name, revision);
    const mode: 'add' | 'replace' = options?.mode === 'add' && config.strategy === 'authorization_code_pkce' ? 'add' : 'replace';
    const previous =
      mode === 'add'
        ? null
        : options?.replaceConnectionId
          ? await this.repo.findById(options.replaceConnectionId)
          : await this.repo.findByProvider(config.name);
    if (this.revisions.get(config.name) !== revision) throw new Error('OAuth flow was superseded.');
    this.snapshots.set(config.name, {
      mode,
      label: options?.label?.trim() || undefined,
      previous: previous ? { id: previous.id, updatedAt: previous.updatedAt } : null,
    });
    if (config.strategy === 'github_copilot_cli') {
      const existing = previous;
      if (existing?.status === 'connected')
        throw new Error(
          'The official local runtime already has a connected account. Account replacement requires an isolated login profile to preserve local credentials.',
        );
      this.githubCopilotRuntime.initiateLogin();
      return { authUrl: null, externalBrowserOpened: true };
    }
    return this.flowService.initiateFlow(providerName);
  }

  async completeFlow(providerName: string): Promise<{ connectionId?: string; email?: string; models: Array<{ id: string; name: string }> }> {
    const config = getOAuthConfig(providerName);
    if (!config) throw new Error(`OAuth not supported for provider: ${providerName}`);

    const revision = this.revisions.get(config.name);
    if (!revision) throw new Error('No pending OAuth flow');
    if (this.completing.has(revision)) throw new Error('OAuth completion already in progress');
    this.completing.add(revision);
    const pending = this.snapshots.get(config.name) ?? { mode: 'replace' as const, previous: null };
    try {
      if (config.strategy === 'github_copilot_cli') return await this.completeGitHubCopilotFlow(config.name, pending.previous, revision);

      const tokens = await this.flowService.waitForCallback(providerName);
      const userInfo = this.extractUserInfo(tokens.idToken);
      const accountId = this.extractAccountId(tokens.idToken) || this.extractAccountId(tokens.accessToken);
      const expiresAt = tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000) : undefined;

      const candidate = Object.assign(new OAuthConnectionEntity(), {
        providerName: config.name,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        idToken: tokens.idToken,
        accountId,
        tokenExpiresAt: expiresAt,
        userEmail: userInfo.email,
        userName: userInfo.name,
        ...(pending.label !== undefined ? { label: pending.label } : {}),
        credentialSource: 'encrypted_tokens',
        status: 'connected',
      });
      const models = await this.modelDiscovery.validateCandidate(candidate);
      if (this.revisions.get(config.name) !== revision) throw new Error('OAuth flow was superseded. Restart the connection flow.');
      const connection =
        pending.mode === 'add'
          ? await this.repo.promote(candidate, null, { mode: 'add' })
          : await this.repo.promote(candidate, pending.previous ? { id: pending.previous.id, updatedAt: pending.previous.updatedAt } : null);
      this.logger.info(`OAuth connected: ${config.name} (${pending.mode}), ${models.length} models`);
      return { connectionId: connection.id, email: connection.userEmail, models };
    } finally {
      this.completing.delete(revision);
      if (this.revisions.get(config.name) === revision) {
        this.revisions.delete(config.name);
        this.snapshots.delete(config.name);
      }
    }
  }

  cancel(providerName: string): void {
    const config = getOAuthConfig(providerName);
    if (!config || config.strategy !== 'authorization_code_pkce') throw new Error('This OAuth flow does not support local cancellation');
    this.revisions.delete(config.name);
    this.snapshots.delete(config.name);
    this.flowService.cancelFlow(providerName);
  }

  private async completeGitHubCopilotFlow(
    providerName: string,
    previous: Pick<OAuthConnectionEntity, 'id' | 'updatedAt'> | null,
    revision: symbol | undefined,
  ): Promise<{ email?: string; models: Array<{ id: string; name: string }> }> {
    const result = await this.githubCopilotRuntime.completeLogin();
    if (!result.auth.isAuthenticated || !result.models.length)
      throw new Error('The candidate GitHub account is not ready. The saved connection was preserved.');
    if (this.revisions.get(providerName) !== revision) throw new Error('OAuth flow was superseded. Restart the connection flow.');
    await this.repo.promote(
      {
        providerName,
        credentialSource: 'official_local_runtime',
        userName: result.auth.login,
      },
      previous ? { id: previous.id, updatedAt: previous.updatedAt } : null,
    );
    const models = result.models.map((model) => ({ id: model.id, name: model.name }));
    this.logger.info(`OAuth connected: ${providerName}, ${models.length} models`);
    return { models };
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

  private extractAccountId(token?: string): string | undefined {
    if (!token) return undefined;
    try {
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
      return payload.chatgpt_account_id || payload['https://api.openai.com/auth']?.chatgpt_account_id || payload.organizations?.[0]?.id;
    } catch {
      return undefined;
    }
  }
}

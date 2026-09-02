import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { getOAuthConfig } from '../config/oauth-providers.config';
import { OAuthConnectionsRepository } from '../repositories/oauth-connections.repository';
import { GitHubCopilotRuntimeService } from '../services/github-copilot-runtime.service';
import { OAuthFlowService } from '../services/oauth-flow.service';
import { OAuthModelDiscoveryService } from '../services/oauth-model-discovery.service';

@Injectable()
export class ConnectOAuthUseCase {
  constructor(
    @InjectPinoLogger(ConnectOAuthUseCase.name)
    private readonly logger: PinoLogger,
    private readonly flowService: OAuthFlowService,
    private readonly repo: OAuthConnectionsRepository,
    private readonly modelDiscovery: OAuthModelDiscoveryService,
    private readonly githubCopilotRuntime: GitHubCopilotRuntimeService,
  ) {}

  async initiate(providerName: string): Promise<{ authUrl: string | null; externalBrowserOpened: boolean }> {
    const config = getOAuthConfig(providerName);
    if (!config) throw new Error(`OAuth not supported for provider: ${providerName}`);
    if (config.strategy === 'github_copilot_cli') {
      this.githubCopilotRuntime.initiateLogin();
      return { authUrl: null, externalBrowserOpened: true };
    }
    return this.flowService.initiateFlow(providerName);
  }

  async completeFlow(providerName: string): Promise<{ email?: string; models: Array<{ id: string; name: string }> }> {
    const config = getOAuthConfig(providerName);
    if (!config) throw new Error(`OAuth not supported for provider: ${providerName}`);

    if (config.strategy === 'github_copilot_cli') return this.completeGitHubCopilotFlow(config.name);

    const tokens = await this.flowService.waitForCallback();
    const userInfo = this.extractUserInfo(tokens.idToken);
    const accountId = this.extractAccountId(tokens.idToken) || this.extractAccountId(tokens.accessToken);
    const expiresAt = tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000) : undefined;

    // Upsert: remove existing connection for same provider
    const existing = await this.repo.findByProvider(config.name);
    if (existing) await this.repo.delete(existing.id);

    const connection = await this.repo.create({
      providerName: config.name,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      idToken: tokens.idToken,
      accountId,
      tokenExpiresAt: expiresAt,
      userEmail: userInfo.email,
      userName: userInfo.name,
    });

    const models = await this.modelDiscovery.discoverModels(connection);
    this.logger.info(`OAuth connected: ${config.name} (${userInfo.email}), ${models.length} models`);
    return { email: connection.userEmail, models };
  }

  private async completeGitHubCopilotFlow(providerName: string): Promise<{ email?: string; models: Array<{ id: string; name: string }> }> {
    const result = await this.githubCopilotRuntime.completeLogin();
    const existing = await this.repo.findByProvider(providerName);
    if (existing) await this.repo.delete(existing.id);
    await this.repo.create({
      providerName,
      credentialSource: 'official_local_runtime',
      userName: result.auth.login,
    });
    const models = result.models.map((model) => ({ id: model.id, name: model.name }));
    this.logger.info(`OAuth connected: ${providerName} (${result.auth.login ?? 'GitHub user'}), ${models.length} models`);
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

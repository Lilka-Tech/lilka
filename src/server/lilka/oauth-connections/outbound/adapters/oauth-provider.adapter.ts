import { Injectable } from '@nestjs/common';
import type { LanguageModel } from 'ai';
import { providerFetch } from '@/server/shared/modules/ai/provider-fetch';
import { OPENAI_OAUTH_CONFIG } from '../../domain/config/oauth-providers.config';
import { OAuthConnectionsRepository } from '../../domain/repositories/oauth-connections.repository';
import { OAuthTokenRefreshService } from '../../domain/services/oauth-token-refresh.service';

@Injectable()
export class OAuthProviderAdapter {
  constructor(
    private readonly repo: OAuthConnectionsRepository,
    private readonly tokenRefresh: OAuthTokenRefreshService,
  ) {}

  async getModelInstance(modelName: string, providerName: string, connectionId?: string): Promise<LanguageModel | null> {
    const connection = connectionId
      ? await this.repo.findById(connectionId).then((found) => (found && found.providerName === providerName ? found : null))
      : await this.repo.findDefaultByProvider(providerName);
    if (!connection || connection.status === 'requires_reauth') return null;

    const token = await this.tokenRefresh.getValidToken(connection);

    const { createOpenAI } = await import('@ai-sdk/openai');
    const openai = createOpenAI({
      apiKey: token,
      baseURL: OPENAI_OAUTH_CONFIG.codexBaseUrl,
      fetch: providerFetch,
      headers: {
        ...(connection.accountId ? { 'ChatGPT-Account-Id': connection.accountId } : {}),
        originator: 'codex_cli_rs',
      },
    });

    return openai(modelName);
  }

  isOAuthProvider(providerName: string): boolean {
    return providerName === OPENAI_OAUTH_CONFIG.name;
  }
}

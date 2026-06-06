import { Injectable } from '@nestjs/common';
import { createOpenAI } from '@ai-sdk/openai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { LanguageModel } from 'ai';
import { OPENAI_OAUTH_CONFIG } from '../../domain/config/oauth-providers.config';
import type { OAuthConnectionEntity } from '../../domain/entities/oauth-connection.entity';
import { OAuthConnectionsRepository } from '../../domain/repositories/oauth-connections.repository';
import { OAuthTokenRefreshService } from '../../domain/services/oauth-token-refresh.service';

@Injectable()
export class OAuthProviderAdapter {
  constructor(
    @InjectPinoLogger(OAuthProviderAdapter.name)
    private readonly logger: PinoLogger,
    private readonly repo: OAuthConnectionsRepository,
    private readonly tokenRefresh: OAuthTokenRefreshService,
  ) {}

  async getModelInstance(modelName: string, providerName: string): Promise<LanguageModel | null> {
    const connection = await this.repo.findByProvider(providerName);
    if (!connection || connection.status === 'requires_reauth') return null;

    const token = await this.tokenRefresh.getValidToken(connection);

    const openai = createOpenAI({
      apiKey: token,
      baseURL: `${OPENAI_OAUTH_CONFIG.codexBaseUrl}/responses`,
    });

    return openai(modelName);
  }

  isOAuthProvider(providerName: string): boolean {
    return providerName.endsWith('-account');
  }
}

import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { getOAuthConfig } from '../config/oauth-providers.config';
import type { OAuthConnectionEntity } from '../entities/oauth-connection.entity';
import { OAuthTokenRefreshService } from './oauth-token-refresh.service';

export type OAuthModel = { id: string; name: string };

const FALLBACK_CODEX_MODELS: OAuthModel[] = [
  { id: 'gpt-4o', name: 'GPT-4o' },
  { id: 'gpt-4o-mini', name: 'GPT-4o Mini' },
  { id: 'o3', name: 'o3' },
  { id: 'o3-mini', name: 'o3 Mini' },
  { id: 'o4-mini', name: 'o4 Mini' },
  { id: 'codex-mini', name: 'Codex Mini' },
];

@Injectable()
export class OAuthModelDiscoveryService {
  constructor(
    @InjectPinoLogger(OAuthModelDiscoveryService.name)
    private readonly logger: PinoLogger,
    private readonly tokenRefresh: OAuthTokenRefreshService,
  ) {}

  async discoverModels(connection: OAuthConnectionEntity): Promise<OAuthModel[]> {
    const providerKey = connection.providerName.replace('-account', '');
    const config = getOAuthConfig(providerKey);
    if (!config) return FALLBACK_CODEX_MODELS;

    try {
      const token = await this.tokenRefresh.getValidToken(connection);
      const response = await fetch(`${config.codexBaseUrl}/models`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) {
        this.logger.warn(`Model discovery failed (${response.status}), using fallback`);
        return FALLBACK_CODEX_MODELS;
      }

      const data = (await response.json()) as { models?: Array<{ slug: string; name?: string }> };
      if (!data.models?.length) return FALLBACK_CODEX_MODELS;

      return data.models.map((m) => ({ id: m.slug, name: m.name || m.slug }));
    } catch (err) {
      this.logger.warn(`Model discovery error: ${err}, using fallback`);
      return FALLBACK_CODEX_MODELS;
    }
  }
}

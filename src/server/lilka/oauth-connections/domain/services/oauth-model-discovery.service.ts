import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { getOAuthConfig, isLlmSubscriptionOAuthProvider } from '../config/oauth-providers.config';
import type { OAuthConnectionEntity } from '../entities/oauth-connection.entity';
import { GitHubCopilotRuntimeService } from './github-copilot-runtime.service';
import { OAuthTokenRefreshService } from './oauth-token-refresh.service';

export type OAuthModel = {
  id: string;
  name: string;
  contextWindow?: number | null;
  supportsTools?: boolean;
  supportsStreaming?: boolean;
};

const FALLBACK_CODEX_MODELS: OAuthModel[] = [
  { id: 'gpt-5.5', name: 'GPT-5.5', supportsTools: true, supportsStreaming: true },
  { id: 'gpt-5.4', name: 'GPT-5.4', supportsTools: true, supportsStreaming: true },
  { id: 'gpt-5.4-mini', name: 'GPT-5.4 Mini', supportsTools: true, supportsStreaming: true },
  { id: 'gpt-5.3-codex', name: 'GPT-5.3 Codex', supportsTools: true, supportsStreaming: true },
  { id: 'gpt-5.2', name: 'GPT-5.2', supportsTools: true, supportsStreaming: true },
];

const CODEX_CLIENT_VERSION = '0.130.0';

@Injectable()
export class OAuthModelDiscoveryService {
  constructor(
    @InjectPinoLogger(OAuthModelDiscoveryService.name)
    private readonly logger: PinoLogger,
    private readonly tokenRefresh: OAuthTokenRefreshService,
    private readonly githubCopilotRuntime: GitHubCopilotRuntimeService,
  ) {}

  /** Validate the candidate itself. Unlike discovery, this never substitutes a fallback catalog. */
  async validateCandidate(connection: OAuthConnectionEntity): Promise<OAuthModel[]> {
    const config = getOAuthConfig(connection.providerName.replace('-account', ''));
    if (!config || !connection.accessToken || !config.codexBaseUrl.trim()) throw new Error('OAuth candidate is incomplete.');
    const headers = new Headers({ Authorization: `Bearer ${connection.accessToken}`, originator: 'codex_cli_rs' });
    if (connection.accountId) headers.set('ChatGPT-Account-Id', connection.accountId);
    try {
      const response = await fetch(`${config.codexBaseUrl}/models?client_version=${CODEX_CLIENT_VERSION}`, { headers, signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error('OAuth candidate unavailable');
      const data = (await response.json()) as { models?: unknown[] };
      const models = (Array.isArray(data.models) ? data.models : []).filter(
        (model): model is Record<string, unknown> & { slug: string } =>
          Boolean(model) &&
          typeof model === 'object' &&
          typeof (model as Record<string, unknown>).slug === 'string' &&
          Boolean((model as Record<string, unknown>).slug),
      );
      if (!models.length) throw new Error('OAuth candidate has no models');
      return models.map((model) => ({
        id: model.slug,
        name: typeof model.display_name === 'string' ? model.display_name : model.slug,
        contextWindow: typeof model.context_window === 'number' ? model.context_window : null,
        supportsTools: true,
        supportsStreaming: true,
      }));
    } catch {
      throw new Error('The new account could not be validated. The saved connection was preserved.');
    }
  }

  async discoverModels(connection: OAuthConnectionEntity): Promise<OAuthModel[]> {
    const providerKey = connection.providerName.replace('-account', '');
    const config = getOAuthConfig(providerKey);
    if (!config || !isLlmSubscriptionOAuthProvider(config) || !config.codexBaseUrl.trim()) return [];

    if (config.strategy === 'github_copilot_cli') {
      const result = await this.githubCopilotRuntime.inspectAccount();
      return result.models.map((model) => ({
        id: model.id,
        name: model.name,
        contextWindow: model.capabilities.limits.max_context_window_tokens || null,
        supportsTools: true,
        supportsStreaming: true,
      }));
    }

    try {
      const token = await this.tokenRefresh.getValidToken(connection);
      const headers = new Headers([
        ['Authorization', `Bearer ${token}`],
        ['originator', 'codex_cli_rs'],
      ]);
      if (connection.accountId) headers.set('ChatGPT-Account-Id', connection.accountId);

      const response = await fetch(`${config.codexBaseUrl}/models?client_version=${CODEX_CLIENT_VERSION}`, {
        headers,
      });

      if (!response.ok) {
        this.logger.warn(`Model discovery failed (${response.status}), using fallback`);
        return FALLBACK_CODEX_MODELS;
      }

      const data = (await response.json()) as { models?: Array<Record<string, unknown>> };
      if (!data.models?.length) return FALLBACK_CODEX_MODELS;

      return data.models
        .filter((m): m is Record<string, unknown> & { slug: string } => typeof m.slug === 'string')
        .map((m) => ({
          id: m.slug,
          name: typeof m.display_name === 'string' ? m.display_name : typeof m.name === 'string' ? m.name : m.slug,
          contextWindow: typeof m.context_window === 'number' ? m.context_window : null,
          supportsTools: true,
          supportsStreaming: true,
        }));
    } catch (err) {
      this.logger.warn(`Model discovery error: ${err}, using fallback`);
      return FALLBACK_CODEX_MODELS;
    }
  }
}

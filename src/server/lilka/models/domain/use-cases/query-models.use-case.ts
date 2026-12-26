import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { getOAuthConfig, isLlmSubscriptionOAuthProvider } from '@/server/lilka/oauth-connections/domain/config/oauth-providers.config';
import { OAuthConnectionsRepository } from '@/server/lilka/oauth-connections/domain/repositories/oauth-connections.repository';
import { OAuthModelDiscoveryService } from '@/server/lilka/oauth-connections/domain/services/oauth-model-discovery.service';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository } from '../repositories/models.repository';

const ACCOUNT_MODEL_SYNC_TTL_MS = 2 * 60 * 1000;

@Injectable()
export class QueryModelsUseCase {
  private readonly lastAccountModelSyncByConnection = new Map<string, number>();

  constructor(
    @InjectPinoLogger(QueryModelsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
    private readonly oauthConnectionsRepository: OAuthConnectionsRepository,
    private readonly oauthModelDiscoveryService: OAuthModelDiscoveryService,
  ) {}

  async execute(): Promise<ModelEntity[]> {
    this.logger.info('Querying models');

    await this.syncConnectedAccountModels();

    const models = await this.modelsRepository.findAll();

    this.logger.info(`Found ${models.length} models`);

    return models;
  }

  /**
   * Re-discovers models for connected OAuth subscription accounts. Passing `force` bypasses the
   * TTL so an explicit user action (e.g. the Models "Sync" button) always refreshes the account
   * model lists instead of returning the cached catalog.
   */
  async syncAccountModels(force = false): Promise<void> {
    await this.syncConnectedAccountModels(force);
  }

  private async syncConnectedAccountModels(force = false): Promise<void> {
    const connections = await this.oauthConnectionsRepository.findAll();
    const now = Date.now();
    const byProvider = new Map<string, { baseUrl: string; models: Map<string, Awaited<ReturnType<OAuthModelDiscoveryService['discoverModels']>>[number]> }>();

    for (const connection of connections) {
      const providerKey = connection.providerName.replace('-account', '');
      const config = getOAuthConfig(providerKey);
      if (!config || !isLlmSubscriptionOAuthProvider(config)) continue;
      if (connection.status !== 'connected' && config.strategy !== 'github_copilot_cli') continue;

      const syncKey = connection.id || connection.providerName;
      const lastSyncAt = this.lastAccountModelSyncByConnection.get(syncKey) ?? 0;
      if (!force && now - lastSyncAt < ACCOUNT_MODEL_SYNC_TTL_MS) continue;

      try {
        const models = await this.oauthModelDiscoveryService.discoverModels(connection);
        let bucket = byProvider.get(connection.providerName);
        if (!bucket) {
          bucket = { baseUrl: config.codexBaseUrl, models: new Map() };
          byProvider.set(connection.providerName, bucket);
        }
        for (const model of models) {
          if (!bucket.models.has(model.id)) bucket.models.set(model.id, model);
        }
        if (connection.status !== 'connected') await this.oauthConnectionsRepository.updateStatus(connection.id, 'connected');
        this.lastAccountModelSyncByConnection.set(syncKey, now);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (config.strategy === 'github_copilot_cli') {
          const status = message.includes('SUBSCRIPTION_UNAVAILABLE')
            ? 'subscription_unavailable'
            : message.includes('RUNTIME')
              ? 'runtime_error'
              : 'requires_reauth';
          await this.oauthConnectionsRepository.updateStatus(connection.id, status);
        }
        this.logger.warn(`Unable to sync account models for ${connection.providerName}: ${error}`);
      }
    }

    for (const [providerName, bucket] of byProvider.entries()) {
      await this.modelsRepository.syncAccountProviderModels(providerName, bucket.baseUrl, [...bucket.models.values()]);
    }
  }
}

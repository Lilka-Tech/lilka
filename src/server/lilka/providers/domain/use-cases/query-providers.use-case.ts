import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { OAuthConnectionsRepository } from '@/server/lilka/oauth-connections/domain/repositories/oauth-connections.repository';
import type { ProviderEntity } from '../entities/provider.entity';
import { ProvidersRepository } from '../repositories/providers.repository';

@Injectable()
export class QueryProvidersUseCase {
  constructor(
    @InjectPinoLogger(QueryProvidersUseCase.name)
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
    @Optional() private readonly oauthConnectionsRepository?: OAuthConnectionsRepository,
  ) {}

  async execute(): Promise<ProviderEntity[]> {
    this.logger.debug({}, 'Querying providers');
    const providers = await this.providersRepository.findAll();
    const oauthConnections = this.oauthConnectionsRepository ? await this.oauthConnectionsRepository.findAll() : [];
    const oauthByProvider = new Map<string, typeof oauthConnections>();
    for (const connection of oauthConnections) {
      const list = oauthByProvider.get(connection.providerName) ?? [];
      list.push(connection);
      oauthByProvider.set(connection.providerName, list);
    }

    return providers
      .filter((provider) => !['custom-models', 'lilka-free'].includes(provider.name))
      .map((provider) => {
        if (provider.name !== 'openai-account') return provider;
        const accounts = oauthByProvider.get(provider.name) ?? [];
        if (accounts.length === 0) return provider;
        return {
          ...provider,
          credentials: accounts.map((account) => ({
            id: account.id,
            name: account.label?.trim() || account.userEmail || account.userName || account.id.slice(0, 8),
            apiKey: account.status === 'connected' ? 'oauth' : '',
          })),
        };
      })
      .sort((left, right) => left.name.localeCompare(right.name, 'en', { sensitivity: 'base' }));
  }
}

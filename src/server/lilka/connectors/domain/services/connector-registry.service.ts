import { Injectable } from '@nestjs/common';
import type { ConnectorProviderContract, ConnectorProviderMeta } from '../contracts/connector-provider.interface';
import type { ConnectorCategory } from '../types/connector.types';

@Injectable()
export class ConnectorRegistryService {
  private readonly providers = new Map<string, ConnectorProviderContract>();

  register(provider: ConnectorProviderContract): void {
    this.providers.set(provider.meta.slug, provider);
  }

  get(slug: string): ConnectorProviderContract | undefined {
    return this.providers.get(slug);
  }

  listAll(): ConnectorProviderMeta[] {
    return Array.from(this.providers.values()).map((p) => p.meta);
  }

  getByCategory(category: ConnectorCategory): ConnectorProviderMeta[] {
    return this.listAll().filter((m) => m.category === category);
  }
}

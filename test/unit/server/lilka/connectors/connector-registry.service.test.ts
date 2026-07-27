import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { ConnectorRegistryService } from '@/server/lilka/connectors/domain/services/connector-registry.service';
import type { ConnectorProviderContract, ConnectorProviderMeta } from '@/server/lilka/connectors/domain/contracts/connector-provider.interface';

describe('ConnectorRegistryService', () => {
  let service: ConnectorRegistryService;

  beforeEach(() => {
    service = new ConnectorRegistryService();
  });

  it('should register a provider and retrieve it by slug', () => {
    const mockProvider = {
      meta: { slug: 'test', displayName: 'Test', icon: 'icon', category: 'docs' as const, authMethods: ['oauth'] as const, description: 'Test provider' },
      getToolDefinitions: mock(),
      testConnection: mock(),
    } as unknown as ConnectorProviderContract;

    service.register(mockProvider);
    const retrieved = service.get('test');

    expect(retrieved).toBe(mockProvider);
  });

  it('should return undefined for unregistered slug', () => {
    const result = service.get('nonexistent');
    expect(result).toBeUndefined();
  });

  it('should list all registered providers', () => {
    const provider1 = {
      meta: { slug: 'notion', displayName: 'Notion', icon: 'book', category: 'docs' as const, authMethods: ['oauth'] as const, description: 'Notion' },
      getToolDefinitions: mock(),
      testConnection: mock(),
    } as unknown as ConnectorProviderContract;

    const provider2 = {
      meta: { slug: 'slack', displayName: 'Slack', icon: 'message', category: 'messaging' as const, authMethods: ['oauth'] as const, description: 'Slack' },
      getToolDefinitions: mock(),
      testConnection: mock(),
    } as unknown as ConnectorProviderContract;

    service.register(provider1);
    service.register(provider2);

    const all = service.listAll();
    expect(all).toHaveLength(2);
    expect(all.map((p) => p.slug)).toContain('notion');
    expect(all.map((p) => p.slug)).toContain('slack');
  });

  it('should filter providers by category', () => {
    const docsProvider = {
      meta: { slug: 'notion', displayName: 'Notion', icon: 'book', category: 'docs' as const, authMethods: ['oauth'] as const, description: 'Notion' },
      getToolDefinitions: mock(),
      testConnection: mock(),
    } as unknown as ConnectorProviderContract;

    const messagingProvider = {
      meta: { slug: 'slack', displayName: 'Slack', icon: 'message', category: 'messaging' as const, authMethods: ['oauth'] as const, description: 'Slack' },
      getToolDefinitions: mock(),
      testConnection: mock(),
    } as unknown as ConnectorProviderContract;

    const emptyProvider = {
      meta: { slug: 'empty', displayName: 'Empty', icon: 'none', category: '' as const, authMethods: [] as const, description: 'Empty' },
      getToolDefinitions: mock(),
      testConnection: mock(),
    } as unknown as ConnectorProviderContract;

    service.register(docsProvider);
    service.register(messagingProvider);
    service.register(emptyProvider);

    const docs = service.getByCategory('docs');
    expect(docs).toHaveLength(1);
    expect(docs[0].slug).toBe('notion');

    const messaging = service.getByCategory('messaging');
    expect(messaging).toHaveLength(1);
    expect(messaging[0].slug).toBe('slack');

    const empty = service.getByCategory('');
    expect(empty).toHaveLength(1);
    expect(empty[0].slug).toBe('empty');
  });

  it('should return empty array when filtering by non-existent category', () => {
    service.register({
      meta: { slug: 'test', displayName: 'Test', icon: 'icon', category: 'docs' as const, authMethods: ['oauth'] as const, description: 'Test' },
      getToolDefinitions: mock(),
      testConnection: mock(),
    } as unknown as ConnectorProviderContract);

    const result = service.getByCategory('nonexistent');
    expect(result).toHaveLength(0);
  });

  it('should allow overwriting a registered provider by slug', () => {
    const original = {
      meta: { slug: 'test', displayName: 'Original', icon: 'icon', category: 'docs' as const, authMethods: ['oauth'] as const, description: 'Original' },
      getToolDefinitions: mock(),
      testConnection: mock(),
    } as unknown as ConnectorProviderContract;

    const updated = {
      meta: { slug: 'test', displayName: 'Updated', icon: 'icon', category: 'docs' as const, authMethods: ['oauth'] as const, description: 'Updated' },
      getToolDefinitions: mock(),
      testConnection: mock(),
    } as unknown as ConnectorProviderContract;

    service.register(original);
    service.register(updated);

    const result = service.get('test');
    expect(result).toBe(updated);
    expect(result?.meta.displayName).toBe('Updated');
  });

  it('should return metadata only from listAll, not full provider', () => {
    const mockProvider = {
      meta: { slug: 'test', displayName: 'Test', icon: 'icon', category: 'docs' as const, authMethods: ['oauth'] as const, description: 'Test' },
      getToolDefinitions: mock(),
      testConnection: mock(),
    } as unknown as ConnectorProviderContract;

    service.register(mockProvider);
    const all = service.listAll();

    expect(all).toHaveLength(1);
    expect(all[0]).toEqual(mockProvider.meta);
    expect(all[0]).not.toBe(mockProvider);
  });
});

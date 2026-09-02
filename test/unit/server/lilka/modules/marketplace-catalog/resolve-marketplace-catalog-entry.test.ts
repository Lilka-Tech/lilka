import { describe, expect, it } from 'bun:test';
import { resolveMarketplaceCatalogEntry } from '@/server/lilka/marketplace-catalog/domain/marketplace-catalog.schema';

describe('resolveMarketplaceCatalogEntry', () => {
  it('normalizes v2 decentralized plugin entries', () => {
    const resolved = resolveMarketplaceCatalogEntry({
      id: 'demo',
      name: 'Demo',
      description: 'Demo plugin',
      type: 'plugin',
      source: {
        kind: 'github',
        owner: 'acme',
        repo: 'demo-plugin',
        ref: 'a'.repeat(40),
        path: './plugins/demo',
        format: 'claude',
      },
      digest: `sha256:${'b'.repeat(64)}`,
      version: '1.0.0',
      downloads: 0,
      tags: [],
      publishedAt: '2026-01-01T00:00:00.000Z',
      pluginFormat: 'claude',
      systemBehaviors: { 'streaming-status': { enabled: true } },
    });
    expect(resolved.repository).toBe('acme/demo-plugin');
    expect(resolved.path).toBe('plugins/demo');
    expect(resolved.pluginFormat).toBe('claude');
    expect(resolved.systemBehaviors?.['streaming-status']?.enabled).toBe(true);
  });
});

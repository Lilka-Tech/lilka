import { describe, expect, it, mock } from 'bun:test';
import { ExternalCatalogHttpAdapter } from '@/server/marketplace/catalog-publishing/outbound/adapters/external-catalog-http.adapter';

describe('ExternalCatalogHttpAdapter', () => {
  it('returns JSON for successful responses with shared timeout and headers', async () => {
    const httpPort = {
      get: mock(async () => [{ statusCode: 200, headers: {}, body: { ok: true } }, null]),
    };
    const client = new ExternalCatalogHttpAdapter(httpPort as any);

    const result = await client.getJson('https://catalog.example/search', { q: 'theme' });

    expect(result).toEqual({ ok: true });
    expect(httpPort.get).toHaveBeenCalledWith({
      url: 'https://catalog.example/search',
      query: { q: 'theme' },
      timeout: 5000,
      failureLogLevel: 'debug',
      responseType: 'json',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Lilka-Catalog/1.0',
      },
    });
  });

  it('returns null for timeout or transport errors', async () => {
    const httpPort = {
      get: mock(async () => [null, new Error('timeout')]),
    };
    const client = new ExternalCatalogHttpAdapter(httpPort as any);

    await expect(client.getJson('https://catalog.example/search')).resolves.toBeNull();
  });

  it('returns null for non-2xx responses', async () => {
    const httpPort = {
      get: mock(async () => [{ statusCode: 500, headers: {}, body: { error: 'bad' } }, null]),
    };
    const client = new ExternalCatalogHttpAdapter(httpPort as any);

    await expect(client.getJson('https://catalog.example/search')).resolves.toBeNull();
  });

  it('returns null for invalid JSON reported by the shared HttpPort', async () => {
    const httpPort = {
      get: mock(async () => [null, new Error('Invalid JSON response body')]),
    };
    const client = new ExternalCatalogHttpAdapter(httpPort as any);

    await expect(client.getJson('https://catalog.example/search')).resolves.toBeNull();
  });
});

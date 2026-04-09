import { describe, expect, it } from 'bun:test';
import { MarketplaceClientService } from '@/server/modules/lilka/marketplace-client/domain/services/marketplace-client.service';

function makeMockHttpPort(responseBody: any = {}, statusCode = 200) {
  return {
    get: async () => ({ statusCode, body: responseBody }),
    post: async () => ({ statusCode, body: responseBody }),
    put: async () => ({ statusCode, body: responseBody }),
    delete: async () => ({ statusCode, body: responseBody }),
  } as any;
}

function makeMockLogger() {
  return {
    warn: () => {},
    error: () => {},
    info: () => {},
    debug: () => {},
  } as any;
}

describe('MarketplaceClientService', () => {
  it('returns error when marketplace URL is not configured', async () => {
    const originalEnv = process.env.MARKETPLACE_API_URL;
    delete process.env.MARKETPLACE_API_URL;

    const service = new MarketplaceClientService(makeMockHttpPort(), makeMockLogger());
    await expect(service.browseListings('token', { page: 1, limit: 20 })).rejects.toThrow(
      'Marketplace not configured',
    );

    process.env.MARKETPLACE_API_URL = originalEnv;
  });

  it('browses listings via HTTP', async () => {
    const originalEnv = process.env.MARKETPLACE_API_URL;
    process.env.MARKETPLACE_API_URL = 'https://marketplace.test';

    const mockResponse = { listings: [], total: 0, page: 1 };
    const wrappedResponse = { result: { data: mockResponse } };
    const service = new MarketplaceClientService(makeMockHttpPort(wrappedResponse), makeMockLogger());
    const result = await service.browseListings('token', { page: 1, limit: 20 });
    expect(result).toEqual(mockResponse);

    process.env.MARKETPLACE_API_URL = originalEnv;
  });

  it('passes auth token in headers', async () => {
    const originalEnv = process.env.MARKETPLACE_API_URL;
    process.env.MARKETPLACE_API_URL = 'https://marketplace.test';

    let capturedHeaders: any;
    const httpPort = {
      get: async (opts: any) => {
        capturedHeaders = opts.headers;
        return { statusCode: 200, body: { result: { data: {} } } };
      },
    } as any;

    const service = new MarketplaceClientService(httpPort, makeMockLogger());
    await service.getMyProfile('my-token');
    expect(capturedHeaders?.Authorization).toBe('Bearer my-token');

    process.env.MARKETPLACE_API_URL = originalEnv;
  });
});

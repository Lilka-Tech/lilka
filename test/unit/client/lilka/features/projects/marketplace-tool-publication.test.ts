import { afterEach, expect, mock, test } from 'bun:test';

mock.module('@/client/lilka/config', () => ({ resolveApiRestOrigin: () => 'http://local-api.test' }));
mock.module('@/client/lilka/contexts/AuthContext', () => ({ useAuth: () => ({}) }));
mock.module('@/client/lilka/service', () => ({ apiTrpc: {}, trpc: {} }));
const { publishToolArtifact } = await import('@/client/lilka/features/console/views/MarketView/MarketplacePublishDialog');
const originalFetch = globalThis.fetch;
const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});
test('confirms the uploaded archive with a valid JSON body for Fastify', async () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'tenant-a' } });
  const requests: Array<{ url: string; body: unknown }> = [];
  globalThis.fetch = mock(async (input: any, init: any) => {
    const url = String(input);
    requests.push({ url, body: init?.body });
    if (url.endsWith('/submissions')) return Response.json({ submission: { id: 'submission-a' }, uploadUrl: 'http://storage.test/archive' });
    if (url.endsWith('/confirm')) {
      if (init.headers['content-type'] === 'application/json' && !init.body)
        return Response.json({ message: 'Body cannot be empty when content-type is application/json' }, { status: 400 });
      expect(JSON.parse(init.body)).toEqual({});
      return Response.json({ id: 'submission-a', status: 'awaiting_moderation' });
    }
    return new Response(null, { status: 200 });
  }) as typeof fetch;
  const result = await publishToolArtifact({
    artifact: { ref: 'local.tool.qa', version: '1.0.0' },
    type: 'tool',
    priceMinor: 0,
    licenseCode: 'MIT',
    redistributionAttested: true,
    support: { title: 'QA', description: 'QA package', tags: [] },
    getAccessToken: async () => 'local-fixture',
  });
  expect(result.status).toBe('awaiting_moderation');
  expect(requests).toHaveLength(3);
});

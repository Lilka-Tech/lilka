import { afterEach, expect, it, mock } from 'bun:test';

let lookups = 0;
let addresses = [{ address: '93.184.216.34', family: 4 }];
let dispatcher: { connect: { lookup: (...args: any[]) => void } } | undefined;
let destroyed = 0;
let fetched = 0;
const body = 'Public source';
let responseFactory = () => new Response(body, { headers: { 'content-type': 'text/plain' } });
mock.module('node:dns/promises', () => ({
  lookup: async () => {
    lookups++;
    return addresses;
  },
}));
mock.module('undici/index.js', () => ({
  Agent: class {
    constructor(options: typeof dispatcher) {
      dispatcher = options;
    }
    async destroy() {
      destroyed++;
    }
  },
  fetch: async (_url: unknown, options: { redirect: string; dispatcher: unknown }) => {
    fetched++;
    expect(options.redirect).toBe('error');
    expect(options.dispatcher).toBeDefined();
    return responseFactory();
  },
}));
const originalFetch = globalThis.fetch;
globalThis.fetch = mock(async () => new Response(body)) as unknown as typeof fetch;
const { KnowledgeSourceExtractorService } = await import('@/server/lilka/knowledge-labs/domain/services/knowledge-source-extractor.service');
const service = new KnowledgeSourceExtractorService({} as never, {} as never);
afterEach(() => {
  globalThis.fetch = originalFetch;
});
it('pins the validated DNS answer for the actual request instead of resolving the hostname again', async () => {
  const result = await service.extract({ sourceType: 'url', uri: 'https://public.example/document' } as never);
  expect(result.content).toBe('Public source');
  expect(lookups).toBe(1);
  expect(fetched).toBe(1);
  addresses = [{ address: '127.0.0.1', family: 4 }];
  let connected: unknown[] = [];
  dispatcher!.connect.lookup('public.example', {}, (...args: unknown[]) => {
    connected = args;
  });
  expect(connected).toEqual([null, '93.184.216.34', 4]);
  expect(destroyed).toBe(1);
});
it('blocks mapped IPv4, loopback, link local, unspecified and non-public destinations', () => {
  const check = (service as unknown as { isPrivateAddress: (address: string) => boolean }).isPrivateAddress.bind(service);
  for (const address of ['::ffff:127.0.0.1', '::ffff:a9fe:a9fe', '::', '::1', 'fe80::1', '100.64.0.1', '224.0.0.1']) expect(check(address)).toBeTrue();
  expect(check('93.184.216.34')).toBeFalse();
});

it('rejects a DNS answer containing any private address without making an HTTP request', async () => {
  addresses = [
    { address: '93.184.216.34', family: 4 },
    { address: '169.254.169.254', family: 4 },
  ];
  const previous = fetched;
  await expect(service.extract({ sourceType: 'url', uri: 'https://mixed.example' } as never)).rejects.toThrow('Private URL');
  expect(fetched).toBe(previous);
});
it('stops streamed content at the byte limit and destroys the connection on failure', async () => {
  addresses = [{ address: '93.184.216.34', family: 4 }];
  let cancelled = false;
  responseFactory = () =>
    new Response(
      new ReadableStream({
        pull(controller) {
          controller.enqueue(new Uint8Array(8 * 1024 * 1024));
        },
        cancel() {
          cancelled = true;
        },
      }),
    );
  const previous = destroyed;
  await expect(service.extract({ sourceType: 'url', uri: 'https://large.example' } as never)).rejects.toThrow('25 MiB');
  expect(cancelled).toBeTrue();
  expect(destroyed).toBe(previous + 1);
});
it('rejects declared oversize before reading and rejects redirection responses', async () => {
  responseFactory = () => new Response('x', { headers: { 'content-length': String(26 * 1024 * 1024) } });
  await expect(service.extract({ sourceType: 'url', uri: 'https://large.example' } as never)).rejects.toThrow('25 MiB');
  responseFactory = () => new Response('', { status: 302, headers: { location: 'http://169.254.169.254' } });
  await expect(service.extract({ sourceType: 'url', uri: 'https://redirect.example' } as never)).rejects.toThrow('302');
});

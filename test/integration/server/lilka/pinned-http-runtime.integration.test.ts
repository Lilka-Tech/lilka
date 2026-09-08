import { expect, test } from 'bun:test';
import { createServer } from 'node:http';
import { KnowledgeSourceExtractorService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-source-extractor.service';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';

test('Knowledge and custom tools use the pinned address in Bun and consume the body before closing the transport', async () => {
  const hosts: string[] = [];
  const body = 'PINNED_TRANSPORT_7391\n' + 'x'.repeat(2 * 1024 * 1024);
  const server = createServer((request, response) => {
    hosts.push(request.headers.host ?? '');
    response.setHeader('content-type', 'text/plain');
    response.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing listener');
  const hostname = 'must-not-resolve.invalid';
  const url = `http://${hostname}:${address.port}/source`;
  try {
    const knowledge = new KnowledgeSourceExtractorService({} as never, {} as never);
    // Only policy/DNS is replaced; the HTTP implementation opens a real socket.
    (knowledge as unknown as { assertPublicHostname: () => Promise<{ address: string; family: number }> }).assertPublicHostname = async () => ({
      address: '127.0.0.1',
      family: 4,
    });
    const result = await knowledge.extract({ sourceType: 'url', uri: url } as never);
    expect(result.content).toBe(body);
    const tools = new CustomToolRuntimeService({} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    const internal = tools as unknown as { assertHttpTarget: () => Promise<string>; executeHttp: (...args: unknown[]) => Promise<{ body: string }> };
    internal.assertHttpTarget = async () => '127.0.0.1';
    const output = await internal.executeHttp(
      { type: 'http', method: 'GET', url, query: {}, headers: {}, responseType: 'text', allowRedirects: false, maxRedirects: 0 },
      {
        network: { hosts: [hostname], protocols: ['http'], methods: ['GET'], allowPrivate: true, allowRedirects: false },
        limits: { timeoutMs: 5000, maxOutputBytes: 3 * 1024 * 1024 },
      },
      { input: {}, steps: {}, secrets: {} },
    );
    expect(output.body).toBe(body);
    expect(hosts).toEqual([`${hostname}:${address.port}`, `${hostname}:${address.port}`]);
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
});

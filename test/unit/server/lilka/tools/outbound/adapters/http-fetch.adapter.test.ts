import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test';
import { HttpFetchAdapter } from '@/server/lilka/tools/outbound/adapters/http-fetch.adapter';
import { HttpPort } from '@/server/shared/modules/http/http.port';

const mockLogger = { debug: mock(() => {}), error: mock(() => {}), info: mock(() => {}), warn: mock(() => {}) } as any;

let server: ReturnType<typeof Bun.serve>;
let baseUrl: string;
let lastReceivedHeader: string | null = null;

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      lastReceivedHeader = req.headers.get('x-lilka-test');
      if (url.pathname === '/echo' && req.method === 'POST') {
        const body = await req.json();
        return Response.json({ received: body }, { status: 201 });
      }
      if (url.pathname === '/ok') {
        return Response.json({ hello: 'world' });
      }
      if (url.pathname === '/not-found') {
        return new Response('nope', { status: 404 });
      }
      if (url.pathname === '/slow') {
        await new Promise((resolve) => setTimeout(resolve, 500));
        return Response.json({ slow: true });
      }
      return new Response('unhandled', { status: 500 });
    },
  });
  baseUrl = `http://localhost:${server.port}`;
});

afterAll(() => {
  server.stop(true);
});

function buildAdapter(): HttpFetchAdapter {
  return new HttpFetchAdapter(mockLogger, new HttpPort(mockLogger));
}

describe('HttpFetchAdapter (real local HTTP server)', () => {
  it('performs a real GET request and returns status + stringified body', async () => {
    const adapter = buildAdapter();
    const [response, error] = await adapter.fetch({ url: `${baseUrl}/ok` });

    expect(error).toBeNull();
    expect(response?.status).toBe(200);
    expect(JSON.parse(response?.body ?? '{}')).toEqual({ hello: 'world' });
  });

  it('performs a real POST request with a JSON body', async () => {
    const adapter = buildAdapter();
    const [response, error] = await adapter.fetch({
      url: `${baseUrl}/echo`,
      method: 'POST',
      body: JSON.stringify({ name: 'lilka' }),
    });

    expect(error).toBeNull();
    expect(response?.status).toBe(201);
    expect(JSON.parse(response?.body ?? '{}')).toEqual({ received: { name: 'lilka' } });
  });

  it('sends custom headers through to the server', async () => {
    const adapter = buildAdapter();
    await adapter.fetch({ url: `${baseUrl}/ok`, headers: { 'x-lilka-test': 'present' } });
    expect(lastReceivedHeader).toBe('present');
  });

  it('returns a non-null error and no response for a non-2xx/4xx transport-level failure', async () => {
    const adapter = buildAdapter();
    const [response, error] = await adapter.fetch({ url: 'http://127.0.0.1:1/unreachable-port', timeoutMs: 500 });

    expect(response).toBeNull();
    expect(error).not.toBeNull();
  });

  it('still returns a body for a real 404 response (HTTP-level errors are not transport failures)', async () => {
    const adapter = buildAdapter();
    const [response, error] = await adapter.fetch({ url: `${baseUrl}/not-found` });

    expect(error).toBeNull();
    expect(response?.status).toBe(404);
    expect(response?.body).toBe('nope');
  });

  it('respects an explicit timeout and reports a transport error', async () => {
    const adapter = buildAdapter();
    const [response, error] = await adapter.fetch({ url: `${baseUrl}/slow`, timeoutMs: 50 });

    expect(response).toBeNull();
    expect(error).not.toBeNull();
  });

  it('returns an error for an unsupported HTTP method without making a request', async () => {
    const adapter = buildAdapter();
    const [response, error] = await adapter.fetch({ url: `${baseUrl}/ok`, method: 'HEAD' as never });

    expect(response).toBeNull();
    expect(error?.message).toContain('Unsupported HTTP method');
  });

  it('honors an abort signal passed by the caller', async () => {
    const adapter = buildAdapter();
    const controller = new AbortController();
    controller.abort();

    const [response, error] = await adapter.fetch({ url: `${baseUrl}/ok` }, controller.signal);

    expect(response).toBeNull();
    expect(error).not.toBeNull();
  });
});

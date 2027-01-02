import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { Dispatcher, getGlobalDispatcher, setGlobalDispatcher, Request as UndiciRequest } from 'undici/index.js';
import { isLocalHttpUrl, providerFetch } from '@/server/shared/modules/ai/provider-fetch';

test('provider transport bypasses native fetch, preserves native Requests and local responses, streams SSE and handles cancellation', async () => {
  let nativeCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (() => {
    nativeCalls++;
    throw new Error('NATIVE_FETCH_SENTINEL');
  }) as typeof fetch;
  const sockets = new Set<import('node:net').Socket>();
  const server = createServer((request, response) => {
    if (request.url === '/before-headers') return;
    if (request.url === '/redirect') {
      response.writeHead(302, { location: '/complete' });
      response.end();
      return;
    }
    if (request.url === '/echo') {
      const chunks: Buffer[] = [];
      request.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      request.on('end', () => {
        response.writeHead(201, 'Created', { 'content-type': 'application/json', 'x-test': 'preserved' });
        response.end(JSON.stringify({ method: request.method, body: Buffer.concat(chunks).toString(), header: request.headers['x-input'] }));
      });
      return;
    }
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.write('data: first\n\n');
    if (request.url === '/complete') setTimeout(() => response.end('data: [DONE]\n\n'), 10);
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    const complete = await providerFetch(`${base}/complete`);
    assert.equal(complete.headers.get('content-type'), 'text/event-stream');
    assert.equal(await complete.text(), 'data: first\n\ndata: [DONE]\n\n');
    let scopedDispatches = 0;
    const scopedDispatcher = new (class extends Dispatcher {
      dispatch(options: Dispatcher.DispatchOptions, handler: Dispatcher.DispatchHandler) {
        scopedDispatches++;
        return getGlobalDispatcher().dispatch(options, handler);
      }
    })();
    for (const input of [`${base}/complete`, new Request(`${base}/complete`)]) {
      const response = await providerFetch(input, { dispatcher: scopedDispatcher } as RequestInit);
      await response.text();
    }
    assert.equal(scopedDispatches, 2, 'native Request conversion must preserve the scoped dispatcher');
    const nativeRequest = new Request(`${base}/echo`, { method: 'POST', body: 'original', headers: { 'x-input': 'original' } });
    const echoed = await providerFetch(nativeRequest, { method: 'PUT', body: 'replacement', headers: { 'x-input': 'replacement' } });
    assert.equal(echoed.status, 201);
    assert.equal(echoed.statusText, 'Created');
    assert.equal(echoed.headers.get('x-test'), 'preserved');
    assert.equal(echoed.url, `${base}/echo`);
    const cloned = echoed.clone();
    assert.deepEqual(await echoed.json(), { method: 'PUT', body: 'replacement', header: 'replacement' });
    assert.equal(echoed.bodyUsed, true);
    assert.deepEqual(await cloned.json(), { method: 'PUT', body: 'replacement', header: 'replacement' });
    const unmodified = await providerFetch(new Request(`${base}/echo`, { method: 'POST', body: 'unchanged', headers: { 'x-input': 'unchanged' } }));
    assert.deepEqual(await unmodified.json(), { method: 'POST', body: 'unchanged', header: 'unchanged' });
    const locked = new Request(`${base}/echo`, { method: 'POST', body: 'locked' });
    const lock = locked.body!.getReader();
    await assert.rejects(providerFetch(locked), TypeError);
    lock.releaseLock();
    const consumed = new Request(`${base}/echo`, { method: 'POST', body: 'consumed' });
    await consumed.text();
    await assert.rejects(providerFetch(consumed), TypeError);
    const removedSignal = new AbortController();
    const npmRequest = new UndiciRequest(`${base}/complete`, { signal: removedSignal.signal });
    const signalRemoved = await providerFetch(npmRequest as unknown as Request, { signal: null });
    removedSignal.abort();
    assert.match(await signalRemoved.text(), /DONE/);
    const inheritedController = new AbortController();
    const active = await providerFetch(new Request(`${base}/pending`, { signal: inheritedController.signal }));
    const reader = active.body!.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value), /first/);
    inheritedController.abort();
    await assert.rejects(reader.read(), (error: unknown) => error instanceof Error && error.name === 'AbortError');
    const cancelled = await providerFetch(`${base}/pending`, { signal: new AbortController().signal });
    const cancelledReader = cancelled.body!.getReader();
    await cancelledReader.read();
    await cancelledReader.cancel();
    assert.equal((await cancelledReader.read()).done, true);
    const redirected = await providerFetch(`${base}/redirect`, { signal: new AbortController().signal });
    assert.equal(redirected.url, `${base}/complete`);
    assert.equal(redirected.redirected, true);
    const redirectClone = redirected.clone().clone();
    assert.equal(redirectClone.url, redirected.url);
    assert.equal(redirectClone.redirected, true);
    assert.equal(redirectClone.type, redirected.type);
    await Promise.all([redirected.text(), redirectClone.text()]);
    const aborted = new AbortController();
    const reason = new Error('CUSTOM_ABORT');
    aborted.abort(reason);
    await assert.rejects(providerFetch(`${base}/pending`, { signal: aborted.signal }), (error: unknown) => error === reason);
    const controller = new AbortController();
    const pending = providerFetch(`${base}/before-headers`, { signal: controller.signal });
    controller.abort();
    await assert.rejects(pending, (error: unknown) => error instanceof Error && error.name === 'AbortError');
    assert.equal(nativeCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('provider transport never replays a POST on connection reset and recovers on the next independent request', async () => {
  const requests: string[] = [];
  const sockets = new Set<import('node:net').Socket>();
  const server = createServer((request, response) => {
    requests.push(request.url!);
    if (request.url === '/reset-before-headers') {
      request.socket.destroy();
      return;
    }
    if (request.url === '/reset-body') {
      response.writeHead(200, { 'content-type': 'application/json', 'content-length': '1024' });
      response.write('{"partial":');
      setTimeout(() => request.socket.destroy(), 10);
      return;
    }
    response.end('independent-success');
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    await assert.rejects(
      providerFetch(`${base}/reset-before-headers`, { method: 'POST', body: 'synthetic', signal: AbortSignal.timeout(2000) }),
      (error: unknown) => error instanceof Error && error.name !== 'TimeoutError',
    );
    const partial = await providerFetch(`${base}/reset-body`, { method: 'POST', body: 'synthetic', signal: AbortSignal.timeout(2000) });
    await assert.rejects(partial.text(), (error: unknown) => error instanceof Error && error.name !== 'TimeoutError');
    const next = await providerFetch(`${base}/success`, { method: 'POST', body: 'independent', signal: AbortSignal.timeout(2000) });
    assert.equal(await next.text(), 'independent-success');
    assert.deepEqual(requests, ['/reset-before-headers', '/reset-body', '/success']);
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('a reset without AbortSignal rejects its own body and leaves concurrent responses intact', async () => {
  let received = 0;
  const sockets = new Set<import('node:net').Socket>();
  const server = createServer((request, response) => {
    received++;
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.write('first');
    if (request.url === '/reset') setTimeout(() => request.socket.destroy(), 10);
    else setTimeout(() => response.end('last'), 30);
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const [broken, healthy] = await Promise.all([providerFetch(`${base}/reset`), providerFetch(`${base}/healthy`)]);
    const bounded = Promise.race([
      broken.text(),
      new Promise<never>((_, reject) => {
        deadline = setTimeout(() => reject(new Error('BODY_HUNG')), 1000);
      }),
    ]);
    await assert.rejects(bounded, (error: unknown) => error instanceof Error && error.message !== 'BODY_HUNG');
    assert.equal(await healthy.text(), 'firstlast');
    assert.equal(received, 2);
  } finally {
    clearTimeout(deadline);
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('provider transport uses its dedicated default dispatcher instead of the global undici dispatcher', async () => {
  const originalGlobal = getGlobalDispatcher();
  let globalDispatches = 0;
  setGlobalDispatcher(
    new (class extends Dispatcher {
      dispatch(options: Dispatcher.DispatchOptions, handler: Dispatcher.DispatchHandler) {
        globalDispatches++;
        return originalGlobal.dispatch(options, handler);
      }
    })(),
  );
  const sockets = new Set<import('node:net').Socket>();
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.end('dedicated-dispatcher-ok');
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  try {
    const response = await providerFetch(`http://127.0.0.1:${address.port}/health`);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'dedicated-dispatcher-ok');
    assert.equal(globalDispatches, 0);
  } finally {
    setGlobalDispatcher(originalGlobal);
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('HTTPS requests route through native fetch without injecting HTTP/1.1 connection: close', async () => {
  const seen: Array<{ url: string; connectionHeader: string | null; customHeader: string | null }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    seen.push({
      url,
      connectionHeader: headers.get('connection'),
      customHeader: headers.get('x-test'),
    });
    return new Response('data: ok\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;

  try {
    const first = await providerFetch('https://generativelanguage.googleapis.com/v1beta/models/gemini:streamGenerateContent?alt=sse', {
      method: 'POST',
      headers: { 'x-test': 'preserved' },
    });
    assert.equal(await first.text(), 'data: ok\n\n');

    const second = await providerFetch(new Request('https://example.com/sse', { method: 'POST', headers: { 'x-test': 'req' } }));
    assert.equal(await second.text(), 'data: ok\n\n');

    assert.deepEqual(seen, [
      {
        url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini:streamGenerateContent?alt=sse',
        connectionHeader: null,
        customHeader: 'preserved',
      },
      {
        url: 'https://example.com/sse',
        connectionHeader: null,
        customHeader: 'req',
      },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('isLocalHttpUrl matches loopback, private LAN IPs, .local, and bare local hostnames while rejecting public/HTTPS endpoints', () => {
  assert.equal(isLocalHttpUrl('http://127.0.0.1:18080/v1/chat/completions'), true);
  assert.equal(isLocalHttpUrl('http://localhost:11434/v1/chat/completions'), true);
  assert.equal(isLocalHttpUrl('http://[::1]:18080/v1'), true);
  assert.equal(isLocalHttpUrl('http://192.168.250.2:18080/v1'), true);
  assert.equal(isLocalHttpUrl('http://10.0.0.12:8080/v1'), true);
  assert.equal(isLocalHttpUrl('http://172.16.4.2:8080/v1'), true);
  assert.equal(isLocalHttpUrl('http://mac-ia.local:18080/v1'), true);
  assert.equal(isLocalHttpUrl('http://mac-ia:18080/v1'), true);
  assert.equal(isLocalHttpUrl('http://api.openai.com/v1'), false);
  assert.equal(isLocalHttpUrl('https://127.0.0.1:18080/v1'), false);
});

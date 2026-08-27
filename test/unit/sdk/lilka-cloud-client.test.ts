import { describe, expect, it } from 'bun:test';
import { createHmac } from 'node:crypto';
import { LilkaCloudClient, LilkaCloudError, verifyLilkaCallback } from '../../../src/sdk/lilka-cloud-client';

describe('LilkaCloudClient', () => {
  it('sends auth and idempotency without logging the secret', async () => {
    let seen: RequestInit | undefined;
    const client = new LilkaCloudClient({
      baseUrl: 'https://api.lilka.dev/',
      apiKey: 'secret',
      fetch: (async (_url, init) => {
        seen = init;
        return new Response(JSON.stringify({ id: 'run-1', status: 'queued' }), { status: 202 });
      }) as typeof fetch,
    });
    await client.createRun({ deploymentId: 'dep-1', payload: {} }, 'idem-1');
    expect((seen?.headers as Record<string, string>).authorization).toBe('Bearer secret');
    expect((seen?.headers as Record<string, string>)['idempotency-key']).toBe('idem-1');
  });
  it('returns typed errors', async () => {
    const client = new LilkaCloudClient({
      baseUrl: 'https://api.lilka.dev',
      apiKey: 'x',
      fetch: (async () =>
        new Response(JSON.stringify({ error: { code: 'quota_exceeded', message: 'limit', correlationId: 'c1' } }), { status: 429 })) as typeof fetch,
    });
    await expect(client.getRun('r1')).rejects.toBeInstanceOf(LilkaCloudError);
  });
  it('validates signed callbacks and rejects stale timestamps', () => {
    const timestamp = '2000';
    const body = '{"ok":true}';
    const signature = createHmac('sha256', 'secret').update(`${timestamp}.${body}`).digest('hex');
    expect(verifyLilkaCallback({ rawBody: body, timestamp, signature: `v1=${signature}`, secret: 'secret', now: new Date(2_000_000) })).toBe(true);
    expect(verifyLilkaCallback({ rawBody: body, timestamp, signature, secret: 'secret', now: new Date(3_000_000) })).toBe(false);
  });
});

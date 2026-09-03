import { describe, expect, it } from 'bun:test';
import { resolveLocalTrpcUrl } from '@/client/lilka/config';

describe('desktop tRPC URL resolution', () => {
  it('uses the local desktop server from a packaged file URL', () => {
    expect(resolveLocalTrpcUrl(undefined, 'file:')).toBe('http://127.0.0.1:3000/trpc');
  });

  it('keeps relative routing for HTTP development and explicit overrides', () => {
    expect(resolveLocalTrpcUrl(undefined, 'http:')).toBe('/trpc');
    expect(resolveLocalTrpcUrl('https://example.test/trpc', 'file:')).toBe('https://example.test/trpc');
  });
});

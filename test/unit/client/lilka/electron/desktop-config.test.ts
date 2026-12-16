import { describe, expect, it } from 'bun:test';
import {
  LILKA_WEBSITE_DEV_URL,
  LILKA_WEBSITE_PRODUCTION_URL,
  resolveLilkaWebsiteUrl,
  resolveLocalApiUrl,
  resolveLocalTrpcUrl,
  resolvePlatformTrpcUrl,
} from '@/client/lilka/config';

describe('desktop tRPC URL resolution', () => {
  it('uses the same trusted platform origin as the sidecar and retains web development routing', () => {
    expect(resolvePlatformTrpcUrl('https://api.lilka.tech/trpc', 'http://127.0.0.1:59401')).toBe('http://127.0.0.1:59401/trpc');
    expect(resolvePlatformTrpcUrl('https://api.lilka.tech/trpc', 'https://qa.example.test')).toBe('https://qa.example.test/trpc');
    expect(resolvePlatformTrpcUrl(undefined, undefined)).toBe('/api/trpc');
  });
  it('uses the local desktop server from a packaged file URL', () => {
    expect(resolveLocalTrpcUrl(undefined, 'file:')).toBe('http://127.0.0.1:3000/trpc');
  });

  it('keeps relative routing for HTTP development and explicit overrides', () => {
    expect(resolveLocalTrpcUrl(undefined, 'http:')).toBe('/trpc');
    expect(resolveLocalTrpcUrl('https://example.test/trpc', 'file:')).toBe('https://example.test/trpc');
  });
});

describe('desktop local REST URL resolution', () => {
  it('sends health and audio uploads to the injected dynamic desktop port', () => {
    const trpcUrl = resolveLocalTrpcUrl('https://api.example.test/trpc', 'file:', 'http://127.0.0.1:54899/');
    expect(resolveLocalApiUrl('/api/audio-prompts/health', trpcUrl)).toBe('http://127.0.0.1:54899/api/audio-prompts/health');
    expect(resolveLocalApiUrl('/api/audio-prompts?transcribe=true', trpcUrl)).toBe('http://127.0.0.1:54899/api/audio-prompts?transcribe=true');
    expect(resolveLocalApiUrl('/api/audio-prompts?transcribe=false', trpcUrl)).toBe('http://127.0.0.1:54899/api/audio-prompts?transcribe=false');
  });

  it('keeps relative REST paths for HTTP development proxying', () => {
    expect(resolveLocalApiUrl('/api/audio-prompts/health', '/trpc')).toBe('/api/audio-prompts/health');
    expect(resolveLocalApiUrl('/api/audio-prompts?transcribe=true', '/trpc')).toBe('/api/audio-prompts?transcribe=true');
  });
});

describe('Lilka website URL resolution', () => {
  it('opens localhost:5179 in start:dev and lilka.tech in the packaged desktop app', () => {
    expect(resolveLilkaWebsiteUrl(true, { protocol: 'http:', hostname: 'localhost' } as Location)).toBe(LILKA_WEBSITE_DEV_URL);
    expect(resolveLilkaWebsiteUrl(false, { protocol: 'http:', hostname: 'localhost' } as Location)).toBe(LILKA_WEBSITE_DEV_URL);
    expect(resolveLilkaWebsiteUrl(false, { protocol: 'file:', hostname: '' } as Location)).toBe(LILKA_WEBSITE_PRODUCTION_URL);
    expect(resolveLilkaWebsiteUrl(false, undefined)).toBe(LILKA_WEBSITE_PRODUCTION_URL);
  });
});

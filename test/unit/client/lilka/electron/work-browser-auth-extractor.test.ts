import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Session, WebContents } from 'electron';
import { decodeJwt, extractWorkBrowserAuthTokens, findNestedTokensInJsonValue } from '@/client/lilka/electron/work-browser-auth-extractor';
import { updateWorkBrowserProfileConfig } from '@/client/lilka/electron/work-browser-profile-store';
import { clearWorkBrowserTelemetry, recordWorkBrowserNetworkStart } from '@/client/lilka/electron/work-browser-telemetry';

function makeJwt(payload: Record<string, unknown>): string {
  const b64 = (obj: Record<string, unknown>) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.signature_part_123456`;
}

describe('work-browser-auth-extractor', () => {
  let baseDir: string;

  beforeEach(() => {
    baseDir = mkdtempSync(join(tmpdir(), 'lilka-wb-auth-test-'));
  });

  afterEach(() => {
    clearWorkBrowserTelemetry('proj-auth');
    rmSync(baseDir, { recursive: true, force: true });
  });

  it('decodes JWT headers, claims, and expiration status', () => {
    const validJwt = makeJwt({ sub: 'user-42', iss: 'https://auth.example.com', exp: Math.floor(Date.now() / 1000) + 3600 });
    const decoded = decodeJwt(`Bearer ${validJwt}`);
    expect(decoded?.header.alg).toBe('HS256');
    expect(decoded?.payload.sub).toBe('user-42');
    expect(decoded?.isExpired).toBe(false);

    const expiredJwt = makeJwt({ sub: 'user-42', exp: 1000 });
    expect(decodeJwt(expiredJwt)?.isExpired).toBe(true);
    expect(decodeJwt('not-a-jwt')).toBeNull();
  });

  it('extracts nested JWTs from JSON blobs stored in web storage', () => {
    const jwt = makeJwt({ sub: 'supa-user', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600 });
    const blob = JSON.stringify({ currentSession: { access_token: jwt, refresh_token: 'ref_1234567890' } });
    const found = findNestedTokensInJsonValue(blob, 'sb-project-auth-token');
    expect(found.some((entry) => entry.jwt?.payload.sub === 'supa-user')).toBe(true);
    expect(found.some((entry) => entry.key.endsWith('.refresh_token'))).toBe(true);
  });

  it('aggregates tokens from cookies, localStorage, sessionStorage, and network Authorization headers while honoring blocked domains', async () => {
    const cookieJwt = makeJwt({ sub: 'cookie-sub', exp: Math.floor(Date.now() / 1000) + 1800 });
    const lsJwt = makeJwt({ sub: 'ls-sub', exp: Math.floor(Date.now() / 1000) + 1800 });
    const headerJwt = makeJwt({ sub: 'hdr-sub', exp: Math.floor(Date.now() / 1000) + 1800 });

    updateWorkBrowserProfileConfig('proj-auth', { blockedAgentDomains: ['blocked.bank.com'] }, baseDir);

    const mockSession = {
      cookies: {
        get: async () => [
          { domain: '.app.example.com', name: 'auth_jwt', value: cookieJwt, httpOnly: true, secure: true },
          { domain: '.blocked.bank.com', name: 'bank_sid', value: 'super-secret-bank-token', httpOnly: true, secure: true },
        ],
      },
    } as unknown as Session;

    const mockWc = {
      isDestroyed: () => false,
      getURL: () => 'https://app.example.com/dashboard',
      executeJavaScript: async () => ({
        localStorage: { session_blob: JSON.stringify({ access_token: lsJwt }) },
        sessionStorage: { csrf_token: 'csrf_token_987654321' },
      }),
    } as unknown as WebContents;

    recordWorkBrowserNetworkStart('proj-auth', {
      id: 1,
      url: 'https://api.app.example.com/v1/me',
      method: 'GET',
      requestHeaders: { Authorization: `Bearer ${headerJwt}` },
    });

    const extracted = await extractWorkBrowserAuthTokens('proj-auth', mockSession, {
      webContents: mockWc,
      includeValues: true,
      baseDir,
    });

    expect(extracted.tokens.some((t) => t.source === 'cookie' && t.jwtPayload?.sub === 'cookie-sub' && t.value === cookieJwt)).toBe(true);
    expect(extracted.tokens.some((t) => t.source === 'localStorage' && t.jwtPayload?.sub === 'ls-sub')).toBe(true);
    expect(extracted.tokens.some((t) => t.source === 'sessionStorage' && t.key === 'csrf_token')).toBe(true);
    expect(extracted.tokens.some((t) => t.source === 'network_header' && t.jwtPayload?.sub === 'hdr-sub')).toBe(true);
    expect(extracted.tokens.some((t) => t.originOrDomain.includes('blocked.bank.com'))).toBe(false);

    const maskedOnly = await extractWorkBrowserAuthTokens('proj-auth', mockSession, {
      webContents: mockWc,
      includeValues: false,
      baseDir,
    });
    expect(maskedOnly.tokens.every((t) => t.value === undefined && t.maskedValue.length > 0)).toBe(true);
  });
});

import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LiveQuotaProbeSnapshot, QuotaProbeContext } from '@/server/lilka/usage/domain/contracts/usage-quota-probe.port';
import type { LiveQuotaProvider } from '@/server/lilka/usage/domain/enums/usage-source-kind.enum';
import {
  parseAntigravityQuotaOutput,
  probeAntigravityQuota,
  resolveAgyBinary,
} from '@/server/lilka/usage/outbound/adapters/quota-probes/antigravity-quota.probe';
import { parseCursorQuotaSummary, probeCursorQuota } from '@/server/lilka/usage/outbound/adapters/quota-probes/cursor-quota.probe';
import { parseHttpRateLimitReadiness, probeHttpRateLimitQuota } from '@/server/lilka/usage/outbound/adapters/quota-probes/http-ratelimit-quota.probe';
import { isValidAwsRegion, parseKiroQuotaResponse, probeKiroQuota } from '@/server/lilka/usage/outbound/adapters/quota-probes/kiro-quota.probe';
import { parseOpenRouterKeyQuota, probeOpenRouterQuota } from '@/server/lilka/usage/outbound/adapters/quota-probes/openrouter-quota.probe';
import {
  QUOTA_PROBE_TTL_MS,
  QUOTA_RATE_LIMIT_BACKOFF_MS,
  QuotaProbeRegistryAdapter,
} from '@/server/lilka/usage/outbound/adapters/quota-probes/quota-probe-registry.adapter';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'lilka-usage-quotas-'));
  tempDirs.push(dir);
  return dir;
}

function makeProbeContext(provider: LiveQuotaProvider, overrides: Partial<QuotaProbeContext> = {}): QuotaProbeContext {
  const baseDir = overrides.homeDir ?? createTempDir();
  return {
    provider,
    force: false,
    nowMs: Date.UTC(2026, 11, 17, 15, 0, 0),
    homeDir: baseDir,
    lilkaDataDir: overrides.lilkaDataDir ?? join(baseDir, '.lilka-data'),
    previous: null,
    ...overrides,
  };
}

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.signature123`;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('OpenRouter quota probe & parser', () => {
  it('parses USD spend limit and free daily requests windows', () => {
    const parsed = parseOpenRouterKeyQuota({
      data: {
        usage: 2.5,
        limit: 10,
        limit_remaining: 7.5,
        limit_reset: 'monthly',
        is_free_tier: false,
        free_model_daily_requests: { used: 12, limit: 50, remaining: 38 },
      },
    });

    expect(parsed.planLabel).toBe('OpenRouter');
    expect(parsed.windows).toHaveLength(2);
    expect(parsed.windows[0]).toMatchObject({
      label: 'Key Spend Limit',
      usedPercent: 25,
      remainingPercent: 75,
      usedValue: 2.5,
      limitValue: 10,
      unit: 'USD',
      resetsAt: 'monthly',
    });
    expect(parsed.windows[1]).toMatchObject({
      label: 'Free Model Daily Requests',
      usedPercent: 24,
      remainingPercent: 76,
      usedValue: 12,
      limitValue: 50,
      unit: 'requests',
    });
  });

  it('validates API key and host, enforces redirect error, handles 429, and never leaks secrets', async () => {
    const noKey = await probeOpenRouterQuota(makeProbeContext('openrouter'));
    expect(noKey.status).toBe('unavailable');
    expect(noKey.errorCode).toBe('OPENROUTER_KEY_MISSING');

    const badHost = await probeOpenRouterQuota(
      makeProbeContext('openrouter', { openRouterApiKey: 'sk-or-secret123456', openRouterBaseUrl: 'https://proxy.example.com/v1' }),
    );
    expect(badHost.status).toBe('unavailable');
    expect(badHost.errorCode).toBe('OPENROUTER_HOST_MISMATCH');

    const badProtocol = await probeOpenRouterQuota(
      makeProbeContext('openrouter', { openRouterApiKey: 'sk-or-secret123456', openRouterBaseUrl: 'http://openrouter.ai/api/v1' }),
    );
    expect(badProtocol.errorCode).toBe('OPENROUTER_HOST_MISMATCH');

    const badPort = await probeOpenRouterQuota(
      makeProbeContext('openrouter', { openRouterApiKey: 'sk-or-secret123456', openRouterBaseUrl: 'https://openrouter.ai:8443/api/v1' }),
    );
    expect(badPort.errorCode).toBe('OPENROUTER_HOST_MISMATCH');

    const nowMs = Date.UTC(2026, 11, 17, 15, 0, 0);
    const rateLimited = await probeOpenRouterQuota(
      makeProbeContext('openrouter', { nowMs, openRouterApiKey: 'sk-or-secret123456', openRouterBaseUrl: 'https://openrouter.ai/api/v1' }),
      {
        fetcher: (async (_url, init) => {
          expect(init?.redirect).toBe('error');
          return new Response('Too many requests', { status: 429 });
        }) as unknown as typeof fetch,
      },
    );
    expect(rateLimited.status).toBe('rate_limited');
    expect(rateLimited.retryAfterMs).toBe(nowMs + QUOTA_RATE_LIMIT_BACKOFF_MS);

    const networkFailure = await probeOpenRouterQuota(makeProbeContext('openrouter', { openRouterApiKey: 'sk-or-secret123456' }), {
      fetcher: (async () => {
        throw new Error('Failed with Authorization: Bearer sk-or-secret123456');
      }) as unknown as typeof fetch,
    });
    expect(networkFailure.status).toBe('unavailable');
    expect(networkFailure.errorDetail).not.toContain('sk-or-secret123456');
  });
});

describe('Antigravity quota probe & parser', () => {
  it('parses structured JSON groups as well as TSV response fallback', () => {
    const structured = parseAntigravityQuotaOutput(
      JSON.stringify({
        command: {
          data: {
            plan_name: 'Google AI Ultra',
            groups: [
              {
                name: 'Gemini Models',
                quotas: [{ label: 'Weekly', remaining_percentage: 74.2, reset_time: '2026-12-20T00:00:00Z' }],
              },
            ],
          },
        },
      }),
    );
    expect(structured.planLabel).toBe('Google AI Ultra');
    expect(structured.windows).toHaveLength(1);
    expect(structured.windows[0]).toMatchObject({
      group: 'Gemini Models',
      usedPercent: 25.8,
      remainingPercent: 74.2,
      resetsAt: '2026-12-20T00:00:00Z',
    });

    const tsvFallback = parseAntigravityQuotaOutput(
      JSON.stringify({
        plan: 'Antigravity Pro',
        response: 'Gemini Models\tWeekly Limit Remaining\t80%\t2026-12-21T12:00:00Z\nClaude Models\t5h Limit Remaining\t50%\t',
      }),
    );
    expect(tsvFallback.planLabel).toBe('Antigravity Pro');
    expect(tsvFallback.windows).toHaveLength(2);
    expect(tsvFallback.windows[0]!.shortLabel).toBe('Weekly');
    expect(tsvFallback.windows[0]!.usedPercent).toBe(20);
    expect(tsvFallback.windows[1]!.usedPercent).toBe(50);
  });

  it('invokes agy usage --json with allowlisted env, validates executable PATH entries, and sanitizes exec errors', async () => {
    const home = createTempDir();
    const previousSecret = process.env.LILKA_TEST_SECRET_ENV_KEY;
    process.env.LILKA_TEST_SECRET_ENV_KEY = 'super-secret-value';
    let observedEnv: NodeJS.ProcessEnv | undefined;

    try {
      const ok = await probeAntigravityQuota(makeProbeContext('antigravity', { homeDir: home }), {
        execCommand: async (_file, args, opts) => {
          expect(args).toEqual(['usage', '--json']);
          observedEnv = opts.env;
          return {
            stdout: JSON.stringify({ response: 'Gemini Models\tDaily Limit Remaining\t90%\t2026-12-18T00:00:00Z' }),
          };
        },
      });
      expect(ok.status).toBe('ok');
      expect(ok.windows).toHaveLength(1);
      expect(observedEnv?.HOME).toBe(home);
      expect(observedEnv?.LILKA_TEST_SECRET_ENV_KEY).toBeUndefined();
    } finally {
      if (previousSecret === undefined) delete process.env.LILKA_TEST_SECRET_ENV_KEY;
      else process.env.LILKA_TEST_SECRET_ENV_KEY = previousSecret;
    }

    const missing = await probeAntigravityQuota(makeProbeContext('antigravity', { homeDir: home }), { pathEnv: '' });
    expect(missing.status).toBe('unavailable');
    expect(missing.errorCode).toBe('AGY_NOT_FOUND');

    // Non-absolute PATH entries and non-executable files are skipped
    const binDir = join(home, 'bin');
    mkdirSync(binDir, { recursive: true });
    const nonExecBin = join(binDir, 'agy');
    writeFileSync(nonExecBin, '#!/bin/sh\necho ok\n', { mode: 0o644 });
    expect(await resolveAgyBinary(home, `relative/bin:${binDir}`)).toBeNull();
    chmodSync(nonExecBin, 0o755);
    expect(await resolveAgyBinary(home, `relative/bin:${binDir}`)).toBe(nonExecBin);

    // Never leaks raw stderr or full binary path into errorDetail
    const timedOut = await probeAntigravityQuota(makeProbeContext('antigravity', { homeDir: home }), {
      execCommand: async () => {
        const err = Object.assign(new Error('Command failed: /secret/home/.local/bin/agy stderr=Bearer secret123'), {
          killed: true,
          code: 'ETIMEDOUT',
          stderr: 'Authorization: Bearer secret123',
        });
        throw err;
      },
    });
    expect(timedOut.status).toBe('unavailable');
    expect(timedOut.errorDetail).toBe('agy usage command timed out');
    expect(timedOut.errorDetail).not.toContain('secret123');
    expect(timedOut.errorDetail).not.toContain('/secret/home');
  });
});

describe('Cursor quota probe & parser', () => {
  it('parses Individual USD, Auto %, API %, and On-Demand USD', () => {
    const parsed = parseCursorQuotaSummary({
      membershipType: 'enterprise',
      billingCycleEnd: '2026-12-31T00:00:00Z',
      individualUsage: {
        overall: { enabled: true, used: 1250, limit: 5000 },
        plan: { enabled: true, autoPercentUsed: 34.5, apiPercentUsed: 62.25 },
        onDemand: { enabled: true, used: 400, limit: 2000 },
      },
    });

    expect(parsed.planLabel).toBe('Cursor Enterprise');
    expect(parsed.windows).toHaveLength(4);
    expect(parsed.windows[0]).toMatchObject({ usedValue: 12.5, limitValue: 50, unit: 'USD', usedPercent: 25, remainingPercent: 75 });
    expect(parsed.windows[1]).toMatchObject({ label: 'Cursor Models (Auto)', usedPercent: 34.5, remainingPercent: 65.5 });
    expect(parsed.windows[2]).toMatchObject({ label: 'API / Named Models', usedPercent: 62.3, remainingPercent: 37.8 });
    expect(parsed.windows[3]).toMatchObject({ label: 'On-Demand', usedValue: 4, limitValue: 20, unit: 'USD', usedPercent: 20 });
  });

  it('reads state.vscdb read-only and probes cursor usage-summary', async () => {
    const home = createTempDir();
    const cursorDir = join(home, 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage');
    mkdirSync(cursorDir, { recursive: true });
    const db = new Database(join(cursorDir, 'state.vscdb'));
    db.exec('CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value TEXT)');
    db.query('INSERT INTO ItemTable VALUES (?, ?)').run('cursorAuth/accessToken', makeFakeJwt({ sub: 'auth0|u42', exp: 1_900_000_000 }));
    db.close();

    const snap = await probeCursorQuota(makeProbeContext('cursor', { homeDir: home }), {
      fetcher: (async (_url, init) => {
        expect(init?.redirect).toBe('error');
        return new Response(
          JSON.stringify({
            membershipType: 'pro',
            individualUsage: { overall: { used: 500, limit: 2000 } },
          }),
          { status: 200 },
        );
      }) as unknown as typeof fetch,
    });

    expect(snap.status).toBe('ok');
    expect(snap.planLabel).toBe('Cursor Pro');
    expect(snap.windows).toHaveLength(1);

    // Expired Cursor JWT short-circuits before calling network
    const nowMs = Date.UTC(2026, 11, 17, 15, 0, 0);
    const expiredDb = new Database(join(cursorDir, 'state.vscdb'));
    expiredDb
      .query("UPDATE ItemTable SET value = ? WHERE key = 'cursorAuth/accessToken'")
      .run(makeFakeJwt({ sub: 'auth0|u42', exp: Math.floor(nowMs / 1000) - 30 }));
    expiredDb.close();

    let fetchedExpired = false;
    const expiredSnap = await probeCursorQuota(makeProbeContext('cursor', { homeDir: home, nowMs }), {
      fetcher: (async () => {
        fetchedExpired = true;
        return new Response('{}', { status: 200 });
      }) as unknown as typeof fetch,
    });
    expect(fetchedExpired).toBe(false);
    expect(expiredSnap.status).toBe('unavailable');
    expect(expiredSnap.errorCode).toBe('CURSOR_AUTH_EXPIRED');
  });
});

describe('Kiro quota probe & parser', () => {
  it('validates AWS region regex and parses GetUsageLimits breakdowns', () => {
    expect(isValidAwsRegion('us-east-1')).toBe(true);
    expect(isValidAwsRegion('eu-central-1')).toBe(true);
    expect(isValidAwsRegion('us-gov-west-1')).toBe(true);
    expect(isValidAwsRegion('us-east-1.evil.com')).toBe(false);
    expect(isValidAwsRegion('../us-east-1')).toBe(false);
    expect(isValidAwsRegion('us-a-b-c-1')).toBe(false);
    expect(isValidAwsRegion('us-east-100')).toBe(false);

    const parsed = parseKiroQuotaResponse({
      nextDateReset: 1_767_225_600,
      subscriptionInfo: { subscriptionTitle: 'Kiro Pro+' },
      usageBreakdownList: [
        {
          displayNamePlural: 'Credits',
          unit: 'INVOCATIONS',
          currentUsageWithPrecision: 125.5,
          usageLimitWithPrecision: 500,
        },
      ],
    });
    expect(parsed.planLabel).toBe('Kiro Pro+');
    expect(parsed.windows).toHaveLength(1);
    expect(parsed.windows[0]).toMatchObject({
      label: 'Credits',
      unit: 'credits',
      usedValue: 125.5,
      limitValue: 500,
      usedPercent: 25.1,
      remainingPercent: 74.9,
      resetsAt: new Date(1_767_225_600 * 1000).toISOString(),
    });
  });

  it('refreshes expiring OIDC token, writes atomic 0600 sidecar in lilkaDataDir, and calls GetUsageLimits', async () => {
    const home = createTempDir();
    const lilkaDataDir = join(home, 'lilka-data');
    const dbDir = join(home, 'Library', 'Application Support', 'kiro-cli');
    mkdirSync(dbDir, { recursive: true });

    const nowMs = Date.UTC(2026, 11, 17, 15, 0, 0);
    const db = new Database(join(dbDir, 'data.sqlite3'));
    db.exec('CREATE TABLE auth_kv (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE state (key TEXT PRIMARY KEY, value TEXT);');
    db.query('INSERT INTO auth_kv VALUES (?, ?)').run(
      'kirocli:odic:token',
      JSON.stringify({
        access_token: 'expired-access-token',
        refresh_token: 'refresh-tok-1',
        expires_at: new Date(nowMs + 30_000).toISOString(),
        region: 'us-east-1',
      }),
    );
    db.query('INSERT INTO auth_kv VALUES (?, ?)').run(
      'kirocli:odic:device-registration',
      JSON.stringify({ client_id: 'cid-1', client_secret: 'csec-1', region: 'us-east-1' }),
    );
    db.query('INSERT INTO state VALUES (?, ?)').run('api.codewhisperer.profile', JSON.stringify({ arn: 'arn:aws:codewhisperer:us-east-1:123:profile/abc' }));
    db.close();

    const calledUrls: string[] = [];
    const snap = await probeKiroQuota(makeProbeContext('kiro', { homeDir: home, lilkaDataDir, nowMs }), {
      fetcher: (async (url, init) => {
        const urlStr = String(url);
        calledUrls.push(urlStr);
        expect(init?.redirect).toBe('error');
        if (urlStr.includes('oidc.us-east-1.amazonaws.com')) {
          return new Response(JSON.stringify({ accessToken: 'fresh-access-token', refreshToken: 'refresh-tok-2', expiresIn: 3600 }), { status: 200 });
        }
        if (urlStr.includes('codewhisperer.us-east-1.amazonaws.com')) {
          return new Response('fallback', { status: 503 });
        }
        const headers = init?.headers as Record<string, string>;
        expect(headers.authorization).toBe('Bearer fresh-access-token');
        return new Response(
          JSON.stringify({
            subscriptionInfo: { subscriptionTitle: 'Kiro Enterprise' },
            usageBreakdownList: [{ displayName: 'Credits', currentUsage: 20, usageLimit: 100 }],
          }),
          { status: 200 },
        );
      }) as unknown as typeof fetch,
    });

    expect(snap.status).toBe('ok');
    expect(snap.planLabel).toBe('Kiro Enterprise');
    expect(snap.windows).toHaveLength(1);
    expect(calledUrls).toEqual([
      'https://oidc.us-east-1.amazonaws.com/token',
      'https://codewhisperer.us-east-1.amazonaws.com/',
      'https://management.us-east-1.kiro.dev/',
    ]);

    const secretsDir = join(lilkaDataDir, 'secrets');
    expect(statSync(secretsDir).mode & 0o777).toBe(0o700);
    const sidecarPath = join(secretsDir, 'kiro-quota-oauth.json');
    const sidecarMode = statSync(sidecarPath).mode & 0o777;
    expect(sidecarMode).toBe(0o600);
    const sidecarContent = JSON.parse(readFileSync(sidecarPath, 'utf8'));
    expect(sidecarContent.accessToken).toBe('fresh-access-token');
    const expectedSha256Hash = createHash('sha256').update('oidc:us-east-1:arn:aws:codewhisperer:us-east-1:123:profile/abc:cid-1').digest('hex').slice(0, 16);
    expect(sidecarContent.accountHash).toBe(expectedSha256Hash);

    // Rejects non-absolute lilkaDataDir
    const invalidDirSnap = await probeKiroQuota(makeProbeContext('kiro', { homeDir: home, lilkaDataDir: 'relative/path', nowMs }));
    expect(invalidDirSnap.status).toBe('unavailable');
    expect(invalidDirSnap.errorCode).toBe('KIRO_DATA_DIR_INVALID');

    // Rejects symlinked sidecar file when loading cached token
    const decoyPath = join(home, 'decoy.json');
    writeFileSync(
      decoyPath,
      JSON.stringify({ accountHash: expectedSha256Hash, accessToken: 'symlink-token', refreshToken: null, expiresAtMs: nowMs + 900_000, profileArn: null }),
      'utf8',
    );
    rmSync(sidecarPath);
    symlinkSync(decoyPath, sidecarPath);
    let observedAuthHeader = '';
    await probeKiroQuota(makeProbeContext('kiro', { homeDir: home, lilkaDataDir, nowMs }), {
      fetcher: (async (url, init) => {
        if (String(url).includes('oidc.')) return new Response('nope', { status: 400 });
        observedAuthHeader = (init?.headers as Record<string, string>)?.authorization ?? '';
        return new Response(JSON.stringify({ usageBreakdownList: [] }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    expect(observedAuthHeader).toBe('Bearer expired-access-token');
  });
});

describe('HTTP rate-limit readiness probe', () => {
  it('reads free-resource-readiness.json read-only and converts reported quota fields to windows', async () => {
    const home = createTempDir();
    const lilkaDataDir = join(home, 'lilka-data');
    mkdirSync(lilkaDataDir, { recursive: true });

    const readiness = [
      {
        fingerprint: 'a'.repeat(64),
        report: {
          resourceId: 'groq-llama-free',
          kind: 'model',
          status: 'ready',
          checkedAt: 1_765_880_000_000,
          quota: {
            status: 'reported',
            freeRequestsRemaining: 35,
            freeRequestsLimit: 50,
            freeRequestsUsed: 15,
            requestsRemaining: 28,
            tokensRemaining: 12000,
            requestsReset: '2026-12-17T16:00:00Z',
            tokensReset: '2026-12-17T16:00:00Z',
          },
        },
      },
      {
        fingerprint: 'b'.repeat(64),
        report: {
          resourceId: 'unknown-quota-model',
          kind: 'model',
          status: 'ready',
          checkedAt: 1_765_880_000_000,
          quota: { status: 'unknown' },
        },
      },
    ];
    writeFileSync(join(lilkaDataDir, 'free-resource-readiness.json'), JSON.stringify(readiness), 'utf8');

    expect(parseHttpRateLimitReadiness(readiness).windows).toHaveLength(3);

    const snap = await probeHttpRateLimitQuota(makeProbeContext('http-ratelimit', { homeDir: home, lilkaDataDir }));
    expect(snap.status).toBe('ok');
    expect(snap.windows).toHaveLength(3);
    expect(snap.windows[0]).toMatchObject({ group: 'groq-llama-free', usedPercent: 30, remainingPercent: 70, usedValue: 15, limitValue: 50 });
    expect(snap.windows[1]).toMatchObject({ group: 'groq-llama-free', shortLabel: 'Requests', usedValue: 28, resetsAt: '2026-12-17T16:00:00Z' });
    expect(snap.windows[2]).toMatchObject({ group: 'groq-llama-free', shortLabel: 'Tokens', usedValue: 12000, resetsAt: '2026-12-17T16:00:00Z' });
    expect(JSON.stringify(snap)).not.toContain('a'.repeat(64));
  });
});

describe('QuotaProbeRegistryAdapter', () => {
  const cachedWindow = {
    group: 'Cursor',
    label: 'Monthly Cycle',
    shortLabel: 'Monthly',
    usedPercent: 40,
    remainingPercent: 60,
    resetsAt: '2026-12-31T00:00:00Z',
  };

  it('enforces 2m TTL, 5m rate-limit backoff, force bypass, and stale fallback on transient errors', async () => {
    const baseNow = Date.UTC(2026, 11, 17, 16, 0, 0);
    let invocations = 0;

    const okPrev: LiveQuotaProbeSnapshot = {
      provider: 'cursor',
      status: 'ok',
      planLabel: 'Cursor Pro',
      windows: [cachedWindow],
      errorCode: null,
      errorDetail: null,
      fetchedAtMs: baseNow - 30_000,
      retryAfterMs: null,
    };

    const registry = QuotaProbeRegistryAdapter.createWithProbes({
      cursor: async (ctx) => {
        invocations += 1;
        return {
          provider: 'cursor',
          status: 'ok',
          planLabel: 'Cursor Pro Fresh',
          windows: [{ ...cachedWindow, usedPercent: 55, remainingPercent: 45 }],
          errorCode: null,
          errorDetail: null,
          fetchedAtMs: ctx.nowMs,
          retryAfterMs: null,
        };
      },
    });

    expect(registry.listSupportedProviders()).toEqual(['openrouter', 'antigravity', 'cursor', 'kiro', 'http-ratelimit']);

    // Within 2m TTL -> returns cached without invoking probe
    const withinTtl = await registry.probe(makeProbeContext('cursor', { nowMs: baseNow, previous: okPrev }));
    expect(withinTtl).toBe(okPrev);
    expect(invocations).toBe(0);

    // Force bypasses TTL
    const forced = await registry.probe(makeProbeContext('cursor', { nowMs: baseNow, previous: okPrev, force: true }));
    expect(forced.planLabel).toBe('Cursor Pro Fresh');
    expect(invocations).toBe(1);

    // Expired TTL invokes probe
    const expired = await registry.probe(makeProbeContext('cursor', { nowMs: baseNow + QUOTA_PROBE_TTL_MS, previous: okPrev }));
    expect(expired.planLabel).toBe('Cursor Pro Fresh');
    expect(invocations).toBe(2);

    // Rate-limited previous snapshot suppresses probe until retryAfterMs
    const rateLimitedPrev: LiveQuotaProbeSnapshot = {
      ...okPrev,
      status: 'rate_limited',
      errorCode: 'HTTP_429',
      errorDetail: 'Rate limited',
      retryAfterMs: baseNow + QUOTA_RATE_LIMIT_BACKOFF_MS,
    };
    const backedOff = await registry.probe(makeProbeContext('cursor', { nowMs: baseNow + 60_000, previous: rateLimitedPrev }));
    expect(backedOff).toBe(rateLimitedPrev);
    expect(invocations).toBe(2);

    // After retryAfterMs -> resumes probing
    const afterBackoff = await registry.probe(makeProbeContext('cursor', { nowMs: baseNow + QUOTA_RATE_LIMIT_BACKOFF_MS + 1, previous: rateLimitedPrev }));
    expect(afterBackoff.status).toBe('ok');
    expect(invocations).toBe(3);

    // Transient error falls back to stale preserving previous windows
    const failingRegistry = QuotaProbeRegistryAdapter.createWithProbes({
      cursor: async () => {
        throw new Error('ECONNRESET');
      },
      kiro: async (ctx) => ({
        provider: 'kiro',
        status: 'unavailable',
        planLabel: 'Kiro',
        windows: [],
        errorCode: 'KIRO_AUTH_MISSING',
        errorDetail: 'Missing credentials',
        fetchedAtMs: ctx.nowMs,
        retryAfterMs: null,
      }),
    });

    const stale = await failingRegistry.probe(makeProbeContext('cursor', { nowMs: baseNow + QUOTA_PROBE_TTL_MS + 1000, previous: okPrev }));
    expect(stale.status).toBe('stale');
    expect(stale.windows).toEqual([cachedWindow]);
    expect(stale.errorCode).toBe('QUOTA_PROBE_ERROR');

    // Non-transient auth-missing error stays unavailable even with previous windows
    const authMissing = await failingRegistry.probe(
      makeProbeContext('kiro', {
        nowMs: baseNow + QUOTA_PROBE_TTL_MS + 1000,
        previous: { ...okPrev, provider: 'kiro' },
      }),
    );
    expect(authMissing.status).toBe('unavailable');
    expect(authMissing.errorCode).toBe('KIRO_AUTH_MISSING');
  });
});

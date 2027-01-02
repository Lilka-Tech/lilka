import { createHash, randomBytes } from 'node:crypto';
import { chmod, lstat, mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { LiveQuotaProbeSnapshot, QuotaProbeContext, QuotaWindowSnapshot } from '../../../domain/contracts/usage-quota-probe.port';
import {
  asRecord,
  firstDefined,
  firstNonEmptyString,
  openReadOnlySqlite,
  parseEpochMs,
  parseEpochMsOrNull,
  positiveNumberOr,
  readBoundedUtf8,
  readNonEmptyString,
  sanitizeErrorDetail,
} from '../external-collectors/collector-file-utils';
import { resolveKiroCliDbPath } from '../external-collectors/kiro-usage.collector';

const AWS_REGION_PATTERN = /^[a-z]{2}(?:-[a-z]{2,12}){1,2}-\d{1,2}$/;
const OIDC_REFRESH_WINDOW_MS = 120_000;
const OIDC_REFRESH_TIMEOUT_MS = 12_000;
const KIRO_QUOTA_TIMEOUT_MS = 10_000;
const RATE_LIMIT_BACKOFF_MS = 5 * 60 * 1000;
const MAX_SIDECAR_BYTES = 1024 * 1024;

type KiroAuthCredentials = {
  authKind: 'oidc' | 'social';
  region: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAtMs: number;
  clientId: string | null;
  clientSecret: string | null;
  profileArn: string | null;
  accountHash: string;
};

type KiroTokenState = {
  accessToken: string;
  refreshToken: string | null;
  expiresAtMs: number;
};

type KiroSidecarToken = KiroTokenState & {
  accountHash: string;
  profileArn: string | null;
};

export function isValidAwsRegion(region: unknown): region is string {
  return typeof region === 'string' && AWS_REGION_PATTERN.test(region);
}

function parseJsonValue(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function extractCandidateToken(
  token: Record<string, unknown> | null,
  authKind: 'oidc' | 'social',
): { chosen: Record<string, unknown>; authKind: 'oidc' | 'social'; accessToken: string; expiresAtMs: number } | null {
  const accessToken = readNonEmptyString(token?.access_token);
  if (!token || !accessToken) return null;
  const expiresAtMs = token.expires_at ? parseEpochMs(token.expires_at, 0) : 0;
  return { chosen: token, authKind, accessToken, expiresAtMs };
}

function selectPreferredKiroToken(
  odicToken: Record<string, unknown> | null,
  socialToken: Record<string, unknown> | null,
): { chosen: Record<string, unknown>; authKind: 'oidc' | 'social'; accessToken: string } | null {
  const odic = extractCandidateToken(odicToken, 'oidc');
  const social = extractCandidateToken(socialToken, 'social');
  if (odic && (!social || odic.expiresAtMs >= social.expiresAtMs)) return odic;
  return social;
}

function extractKiroProfileArn(stateMap: Map<string, unknown>): string | null {
  const profileRaw = parseJsonValue(stateMap.get('api.codewhisperer.profile'));
  return typeof profileRaw === 'string' ? profileRaw : readNonEmptyString(asRecord(profileRaw)?.arn);
}

function resolveKiroRegion(chosen: Record<string, unknown>, deviceReg: Record<string, unknown> | null, stateMap: Map<string, unknown>): string {
  const idcRegion = parseJsonValue(stateMap.get('auth.idc.region')) ?? stateMap.get('auth.idc.region');
  const raw = firstDefined(chosen.region, deviceReg?.region, idcRegion, 'us-east-1');
  return String(raw).replace(/^"|"$/g, '');
}

function computeKiroAccountHash(authKind: string, region: string, profileArn: string | null, clientId: string | null): string {
  return createHash('sha256')
    .update(`${authKind}:${region}:${profileArn ?? ''}:${clientId ?? ''}`)
    .digest('hex')
    .slice(0, 16);
}

function buildKiroAuthCredentials(authMap: Map<string, unknown>, stateMap: Map<string, unknown>): KiroAuthCredentials | null {
  const odicToken = asRecord(parseJsonValue(authMap.get('kirocli:odic:token')));
  const socialToken = asRecord(parseJsonValue(authMap.get('kirocli:social:token')));
  const selected = selectPreferredKiroToken(odicToken, socialToken);
  if (!selected) return null;

  const deviceReg = asRecord(parseJsonValue(authMap.get('kirocli:odic:device-registration')));
  const profileArn = extractKiroProfileArn(stateMap);
  const region = resolveKiroRegion(selected.chosen, deviceReg, stateMap);
  const clientId = readNonEmptyString(deviceReg?.client_id);

  return {
    authKind: selected.authKind,
    region,
    accessToken: selected.accessToken,
    refreshToken: readNonEmptyString(selected.chosen.refresh_token),
    expiresAtMs: parseEpochMs(selected.chosen.expires_at, 0),
    clientId,
    clientSecret: readNonEmptyString(deviceReg?.client_secret),
    profileArn,
    accountHash: computeKiroAccountHash(selected.authKind, region, profileArn, clientId),
  };
}

async function readKiroAuthFromDb(dbPath: string): Promise<KiroAuthCredentials | null> {
  const db = await openReadOnlySqlite(dbPath);
  if (!db) return null;

  try {
    const authRows = db.query('SELECT key, value FROM auth_kv').all() as Array<{ key?: unknown; value?: unknown }>;
    const stateRows = db.query('SELECT key, value FROM state').all() as Array<{ key?: unknown; value?: unknown }>;
    const authMap = new Map(authRows.map((r) => [String(r.key ?? ''), r.value]));
    const stateMap = new Map(stateRows.map((r) => [String(r.key ?? ''), r.value]));
    return buildKiroAuthCredentials(authMap, stateMap);
  } catch {
    return null;
  } finally {
    db.close();
  }
}

function resolveKiroSidecarPath(lilkaDataDir: string): string | null {
  if (!lilkaDataDir || !isAbsolute(lilkaDataDir)) return null;
  const resolvedDataDir = resolve(lilkaDataDir);
  const sidecarPath = join(resolvedDataDir, 'secrets', 'kiro-quota-oauth.json');
  const rel = relative(resolvedDataDir, sidecarPath);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  return sidecarPath;
}

function parseSidecarPayload(raw: string, accountHash: string): KiroSidecarToken | null {
  const parsed = asRecord(JSON.parse(raw));
  if (!parsed || parsed.accountHash !== accountHash) return null;
  const accessToken = readNonEmptyString(parsed.accessToken);
  if (!accessToken) return null;
  return {
    accountHash,
    accessToken,
    refreshToken: readNonEmptyString(parsed.refreshToken),
    expiresAtMs: positiveNumberOr(parsed.expiresAtMs, 0),
    profileArn: readNonEmptyString(parsed.profileArn),
  };
}

async function loadKiroSidecar(sidecarPath: string, accountHash: string): Promise<KiroSidecarToken | null> {
  try {
    const entryStat = await lstat(sidecarPath);
    if (entryStat.isSymbolicLink() || !entryStat.isFile()) return null;

    const raw = await readBoundedUtf8(sidecarPath, MAX_SIDECAR_BYTES);
    return raw ? parseSidecarPayload(raw, accountHash) : null;
  } catch {
    return null;
  }
}

async function saveKiroSidecarAtomically(sidecarPath: string, data: KiroSidecarToken): Promise<void> {
  const dir = dirname(sidecarPath);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await chmod(dir, 0o700);

  const tmpPath = `${sidecarPath}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    await writeFile(tmpPath, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
    await chmod(tmpPath, 0o600);
    await rename(tmpPath, sidecarPath);
  } catch (error) {
    await unlink(tmpPath).catch(() => undefined);
    throw error;
  }
}

function normalizeKiroBreakdownUnit(rawUnit: unknown, label: string): string {
  const unit = readNonEmptyString(rawUnit) ?? 'credits';
  return unit === 'INVOCATIONS' && /credit/i.test(label) ? 'credits' : unit;
}

function parseKiroBreakdownWindow(item: unknown, defaultResetsAt: string | null): QuotaWindowSnapshot | null {
  const b = asRecord(item);
  if (!b) return null;

  const limit = Number(firstDefined(b.usageLimitWithPrecision, b.usageLimit, 0));
  if (!Number.isFinite(limit) || limit <= 0) return null;

  const used = Number(firstDefined(b.currentUsageWithPrecision, b.currentUsage, 0)) || 0;
  const pct = Math.min(100, Math.max(0, (used / limit) * 100));
  const label = firstNonEmptyString(b.displayNamePlural, b.displayName) ?? 'Credits';
  const itemResetMs = parseEpochMsOrNull(b.nextDateReset);

  return {
    group: 'Kiro',
    label,
    shortLabel: label,
    usedPercent: Math.round(pct * 10) / 10,
    remainingPercent: Math.round((100 - pct) * 10) / 10,
    usedValue: Math.round(used * 100) / 100,
    limitValue: Math.round(limit * 100) / 100,
    unit: normalizeKiroBreakdownUnit(b.unit, label),
    resetsAt: itemResetMs !== null ? new Date(itemResetMs).toISOString() : defaultResetsAt,
  };
}

export function parseKiroQuotaResponse(data: unknown): { planLabel: string; windows: QuotaWindowSnapshot[] } {
  const root = asRecord(data);
  if (!root) {
    return { planLabel: 'Kiro', windows: [] };
  }

  const nextResetMs = parseEpochMsOrNull(root.nextDateReset);
  const defaultResetsAt = nextResetMs !== null ? new Date(nextResetMs).toISOString() : null;
  const subInfo = asRecord(root.subscriptionInfo);
  const planLabel = readNonEmptyString(subInfo?.subscriptionTitle) ?? readNonEmptyString(subInfo?.type) ?? 'Kiro';
  const breakdowns = Array.isArray(root.usageBreakdownList) ? root.usageBreakdownList : [];

  const windows: QuotaWindowSnapshot[] = [];
  for (const item of breakdowns) {
    const window = parseKiroBreakdownWindow(item, defaultResetsAt);
    if (window) windows.push(window);
  }
  return { planLabel, windows };
}

function needsOidcRefresh(creds: KiroAuthCredentials, current: KiroTokenState, nowMs: number): boolean {
  return (
    creds.authKind === 'oidc' &&
    Boolean(current.refreshToken) &&
    Boolean(creds.clientId) &&
    Boolean(creds.clientSecret) &&
    current.expiresAtMs < nowMs + OIDC_REFRESH_WINDOW_MS
  );
}

async function persistRefreshedKiroToken(
  creds: KiroAuthCredentials,
  current: KiroTokenState,
  refreshed: Record<string, unknown>,
  nextAccessToken: string,
  sidecarPath: string,
  nowMs: number,
): Promise<void> {
  const expiresInSec = positiveNumberOr(refreshed.expiresIn, 3600);
  await saveKiroSidecarAtomically(sidecarPath, {
    accountHash: creds.accountHash,
    accessToken: nextAccessToken,
    refreshToken: readNonEmptyString(refreshed.refreshToken) ?? current.refreshToken,
    expiresAtMs: nowMs + expiresInSec * 1000,
    profileArn: creds.profileArn,
  });
}

async function refreshOidcTokenIfNeeded(
  creds: KiroAuthCredentials,
  current: KiroTokenState,
  sidecarPath: string,
  nowMs: number,
  fetcher: typeof fetch,
): Promise<string> {
  if (!needsOidcRefresh(creds, current, nowMs)) {
    return current.accessToken;
  }

  const response = await fetcher(`https://oidc.${creds.region}.amazonaws.com/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      clientId: creds.clientId,
      clientSecret: creds.clientSecret,
      grantType: 'refresh_token',
      refreshToken: current.refreshToken,
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(OIDC_REFRESH_TIMEOUT_MS),
  });

  if (!response.ok) return current.accessToken;
  const refreshed = asRecord(await response.json());
  const nextAccessToken = readNonEmptyString(refreshed?.accessToken);
  if (!refreshed || !nextAccessToken) return current.accessToken;

  await persistRefreshedKiroToken(creds, current, refreshed, nextAccessToken, sidecarPath, nowMs);
  return nextAccessToken;
}

async function resolveEffectiveTokenState(creds: KiroAuthCredentials, sidecarPath: string): Promise<KiroTokenState> {
  const baseState: KiroTokenState = {
    accessToken: creds.accessToken,
    refreshToken: creds.refreshToken,
    expiresAtMs: creds.expiresAtMs,
  };
  const sidecar = await loadKiroSidecar(sidecarPath, creds.accountHash);
  if (!sidecar || sidecar.expiresAtMs <= baseState.expiresAtMs) return baseState;
  return {
    accessToken: sidecar.accessToken,
    refreshToken: sidecar.refreshToken ?? baseState.refreshToken,
    expiresAtMs: sidecar.expiresAtMs,
  };
}

type KiroEndpointOutcome = { kind: 'ok'; payload: unknown } | { kind: 'rate_limited' } | { kind: 'http_error'; lastStatus: number | null };

async function fetchKiroUsageLimits(creds: KiroAuthCredentials, accessToken: string, fetcher: typeof fetch): Promise<KiroEndpointOutcome> {
  const body = JSON.stringify({
    origin: 'AI_EDITOR',
    resourceType: 'AGENTIC_REQUEST',
    ...(creds.profileArn ? { profileArn: creds.profileArn } : {}),
  });
  const endpoints = [`https://codewhisperer.${creds.region}.amazonaws.com/`, `https://management.${creds.region}.kiro.dev/`];
  let lastStatus: number | null = null;

  for (const endpoint of endpoints) {
    const response = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/x-amz-json-1.0',
        'x-amz-target': 'AmazonCodeWhispererService.GetUsageLimits',
        accept: 'application/json',
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(KIRO_QUOTA_TIMEOUT_MS),
    });

    lastStatus = response.status;
    if (response.status === 429) return { kind: 'rate_limited' };
    if (response.ok) return { kind: 'ok', payload: await response.json() };
  }

  return { kind: 'http_error', lastStatus };
}

function buildKiroUnavailableSnapshot(nowMs: number, errorCode: string, errorDetail: string): LiveQuotaProbeSnapshot {
  return {
    provider: 'kiro',
    status: 'unavailable',
    planLabel: 'Kiro',
    windows: [],
    errorCode,
    errorDetail,
    fetchedAtMs: nowMs,
    retryAfterMs: null,
  };
}

function buildKiroRateLimitedSnapshot(context: QuotaProbeContext): LiveQuotaProbeSnapshot {
  const previous = context.previous;
  return {
    provider: 'kiro',
    status: 'rate_limited',
    planLabel: previous?.planLabel ?? 'Kiro',
    windows: previous?.windows ?? [],
    errorCode: 'HTTP_429',
    errorDetail: 'Rate limited by Kiro; retry in 5m',
    fetchedAtMs: previous?.fetchedAtMs ?? context.nowMs,
    retryAfterMs: context.nowMs + RATE_LIMIT_BACKOFF_MS,
  };
}

function mapKiroEndpointOutcome(outcome: KiroEndpointOutcome, context: QuotaProbeContext): LiveQuotaProbeSnapshot {
  if (outcome.kind === 'rate_limited') {
    return buildKiroRateLimitedSnapshot(context);
  }
  if (outcome.kind === 'http_error') {
    const statusLabel = outcome.lastStatus ?? 'UNKNOWN';
    return buildKiroUnavailableSnapshot(context.nowMs, `HTTP_${statusLabel}`, `Kiro quota endpoint returned HTTP ${statusLabel}`);
  }
  const { planLabel, windows } = parseKiroQuotaResponse(outcome.payload);
  return {
    provider: 'kiro',
    status: 'ok',
    planLabel,
    windows,
    errorCode: null,
    errorDetail: null,
    fetchedAtMs: context.nowMs,
    retryAfterMs: null,
  };
}

export type ProbeKiroQuotaOptions = {
  fetcher?: typeof fetch;
};

export async function probeKiroQuota(context: QuotaProbeContext, options: ProbeKiroQuotaOptions = {}): Promise<LiveQuotaProbeSnapshot> {
  const dbPath = await resolveKiroCliDbPath(context.homeDir);
  const creds = await readKiroAuthFromDb(dbPath);
  if (!creds || !isValidAwsRegion(creds.region)) {
    return buildKiroUnavailableSnapshot(context.nowMs, 'KIRO_AUTH_MISSING', 'Local kiro-cli credentials not found or invalid AWS region');
  }

  const sidecarPath = resolveKiroSidecarPath(context.lilkaDataDir);
  if (!sidecarPath) {
    return buildKiroUnavailableSnapshot(context.nowMs, 'KIRO_DATA_DIR_INVALID', 'Invalid Lilka data directory path');
  }

  const fetcher = options.fetcher ?? fetch;
  try {
    const tokenState = await resolveEffectiveTokenState(creds, sidecarPath);
    const accessToken = await refreshOidcTokenIfNeeded(creds, tokenState, sidecarPath, context.nowMs, fetcher);
    const outcome = await fetchKiroUsageLimits(creds, accessToken, fetcher);
    return mapKiroEndpointOutcome(outcome, context);
  } catch (error) {
    return buildKiroUnavailableSnapshot(context.nowMs, 'KIRO_QUOTA_ERROR', sanitizeErrorDetail(error, 'Failed to query Kiro quota'));
  }
}

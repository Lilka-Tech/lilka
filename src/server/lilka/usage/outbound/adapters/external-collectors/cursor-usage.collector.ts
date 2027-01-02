import { join } from 'node:path';
import type {
  CollectedExternalUsageEvent,
  ExternalCollectorRunContext,
  ExternalCollectorRunResult,
} from '../../../domain/contracts/usage-external-collector.port';
import { UsageBillingCategory } from '../../../domain/enums/usage-billing-category.enum';
import { UsageSourceKind } from '../../../domain/enums/usage-source-kind.enum';
import {
  asRecord,
  buildCollectedEvent,
  openReadOnlySqlite,
  parseEpochMs,
  pathExists,
  readNonEmptyString,
  readNonNegativeInt,
  sanitizeErrorDetail,
} from './collector-file-utils';

const CURSOR_USAGE_EVENTS_URL = 'https://cursor.com/api/dashboard/get-filtered-usage-events';
const DEFAULT_CURSOR_BACKFILL_DAYS = 180;
const MIN_BACKFILL_CLAMP_DAYS = 365;
const CHUNK_MS = 30 * 86_400 * 1000;
const PAGE_SIZE = 200;
const MAX_PAGES_PER_CHUNK = 30;
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_CURSOR_TOKEN_LENGTH = 8192;
const CURSOR_UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const CURSOR_JWT_PATTERN = /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/;

export type CursorSessionAuth = {
  cookie: string;
  membershipType: string | null;
  expMs: number | null;
};

export async function resolveCursorStateDbPath(homeDir: string): Promise<string> {
  const macPath = join(homeDir, 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage', 'state.vscdb');
  if (await pathExists(macPath)) return macPath;
  const linuxPath = join(homeDir, '.config', 'Cursor', 'User', 'globalStorage', 'state.vscdb');
  if (await pathExists(linuxPath)) return linuxPath;
  return macPath;
}

function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  const parts = jwt.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = Buffer.from(base64, 'base64').toString('utf8');
    return asRecord(JSON.parse(json));
  } catch {
    return null;
  }
}

function extractValidatedCursorUid(payload: Record<string, unknown> | null): string | null {
  const sub = readNonEmptyString(payload?.sub);
  if (!sub) return null;
  const uid = sub.includes('|') ? (sub.split('|').at(-1) ?? '') : sub;
  return CURSOR_UID_PATTERN.test(uid) ? uid : null;
}

function isValidCursorJwt(token: string | null): token is string {
  return Boolean(token && token.length <= MAX_CURSOR_TOKEN_LENGTH && CURSOR_JWT_PATTERN.test(token));
}

export async function readCursorSessionAuth(stateDbPath: string): Promise<CursorSessionAuth | null> {
  const db = await openReadOnlySqlite(stateDbPath);
  if (!db) return null;
  try {
    const tokenRow = db.query("SELECT value FROM ItemTable WHERE key = 'cursorAuth/accessToken'").get() as { value?: unknown } | null;
    const token = readNonEmptyString(tokenRow?.value);
    if (!isValidCursorJwt(token)) return null;

    const payload = decodeJwtPayload(token);
    const uid = extractValidatedCursorUid(payload);
    if (!uid) return null;

    const membershipRow = db.query("SELECT value FROM ItemTable WHERE key = 'cursorAuth/stripeMembershipType'").get() as { value?: unknown } | null;
    const rawExp = Number(payload?.exp);

    return {
      cookie: `WorkosCursorSessionToken=${uid}%3A%3A${token}`,
      membershipType: readNonEmptyString(membershipRow?.value),
      expMs: Number.isFinite(rawExp) ? rawExp * 1000 : null,
    };
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export function buildCursorApiHeaders(cookie: string, hasBody = false): Record<string, string> {
  const headers: Record<string, string> = {
    cookie,
    'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    accept: 'application/json',
    origin: 'https://cursor.com',
    referer: 'https://cursor.com/dashboard?tab=usage',
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors',
    'sec-fetch-dest': 'empty',
  };
  if (hasBody) {
    headers['content-type'] = 'application/json';
  }
  return headers;
}

function parseCentsToUsd(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const cents = Number(raw);
  return Number.isFinite(cents) && cents >= 0 ? cents / 100 : null;
}

function extractCursorEventMetrics(ev: Record<string, unknown>): {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  providerCostUsd: number | null;
  providerChargedUsd: number | null;
} | null {
  const tokenUsage = asRecord(ev.tokenUsage) ?? {};
  const inputTokens = readNonNegativeInt(tokenUsage.inputTokens);
  const outputTokens = readNonNegativeInt(tokenUsage.outputTokens);
  const cacheReadTokens = readNonNegativeInt(tokenUsage.cacheReadTokens);
  const cacheWriteTokens = readNonNegativeInt(tokenUsage.cacheWriteTokens);
  const providerCostUsd = parseCentsToUsd(tokenUsage.totalCents);
  const providerChargedUsd = parseCentsToUsd(ev.chargedCents);

  const hasTokens = inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens > 0;
  const hasCost = providerCostUsd !== null && providerCostUsd > 0;
  if (!hasTokens && !hasCost) return null;

  return { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, providerCostUsd, providerChargedUsd };
}

function parseCursorUsageEvent(
  rawEvent: unknown,
  membershipType: string | null,
  fallbackNowMs: number,
): { event: CollectedExternalUsageEvent; occurredAtMs: number } | null {
  const ev = asRecord(rawEvent);
  if (!ev) return null;

  const metrics = extractCursorEventMetrics(ev);
  if (!metrics) return null;

  const occurredAtMs = parseEpochMs(ev.timestamp, fallbackNowMs);
  const rawModel = readNonEmptyString(ev.model) ?? 'default';
  const sessionId = readNonEmptyString(ev.conversationId);
  const eventId = readNonEmptyString(ev.usageEventId) ?? `${String(ev.timestamp ?? occurredAtMs)}:${sessionId ?? 'none'}:${rawModel}`;

  const event = buildCollectedEvent({
    eventKey: `cursor:${eventId}`,
    source: UsageSourceKind.CURSOR,
    subProvider: readNonEmptyString(ev.subscriptionProductId) ?? membershipType ?? 'enterprise',
    defaultBillingMode: UsageBillingCategory.ENTERPRISE,
    occurredAtMs,
    sessionId,
    cwd: null,
    rawModel,
    inputTokens: metrics.inputTokens,
    outputTokens: metrics.outputTokens,
    cacheReadTokens: metrics.cacheReadTokens,
    cacheWriteTokens: metrics.cacheWriteTokens,
    reasoningTokens: 0,
    reasoningIncludedInOutput: true,
    providerCostUsd: metrics.providerCostUsd,
    providerChargedUsd: metrics.providerChargedUsd,
    tokenAccuracy: 'exact',
  });

  return { event, occurredAtMs };
}

type CursorPageFetchResult = { ok: true; list: unknown[]; totalCount: number } | { ok: false; errorCode: string; errorDetail: string };

function mapCursorHttpFailure(status: number): { ok: false; errorCode: string; errorDetail: string } {
  if (status === 429) {
    return { ok: false, errorCode: 'CURSOR_RATE_LIMITED', errorDetail: 'Cursor API rate limited (HTTP 429)' };
  }
  if (status === 401 || status === 403) {
    return { ok: false, errorCode: `CURSOR_AUTH_${status}`, errorDetail: `Cursor API authorization failed (HTTP ${status})` };
  }
  return { ok: false, errorCode: `CURSOR_HTTP_${status}`, errorDetail: `Cursor API returned HTTP ${status}` };
}

function extractCursorPagePayload(rawPayload: unknown): { list: unknown[]; totalCount: number } {
  const payload = asRecord(rawPayload);
  const list = Array.isArray(payload?.usageEventsDisplay)
    ? (payload.usageEventsDisplay as unknown[])
    : Array.isArray(payload?.usageEvents)
      ? (payload.usageEvents as unknown[])
      : [];
  const totalCount = Number(payload?.totalUsageEventsCount ?? 0) || 0;
  return { list, totalCount };
}

async function fetchCursorUsagePage(fetcher: typeof fetch, cookie: string, chunkStart: number, chunkEnd: number, page: number): Promise<CursorPageFetchResult> {
  try {
    const response = await fetcher(CURSOR_USAGE_EVENTS_URL, {
      method: 'POST',
      headers: buildCursorApiHeaders(cookie, true),
      body: JSON.stringify({
        startDate: String(Math.floor(chunkStart)),
        endDate: String(Math.floor(chunkEnd)),
        page,
        pageSize: PAGE_SIZE,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      return mapCursorHttpFailure(response.status);
    }

    const { list, totalCount } = extractCursorPagePayload(await response.json());
    return { ok: true, list, totalCount };
  } catch (error) {
    return {
      ok: false,
      errorCode: 'CURSOR_FETCH_ERROR',
      errorDetail: sanitizeErrorDetail(error, 'Failed to query Cursor usage API'),
    };
  }
}

function resolveCursorStartBounds(context: ExternalCollectorRunContext, backfillDays: number): { globalStartMs: number; lastSyncMs: number | null } {
  const minStartMs = Math.max(0, context.nowMs - Math.max(backfillDays, MIN_BACKFILL_CLAMP_DAYS) * 86_400 * 1000);
  const wm = context.getWatermark('api_events');
  const parsedLastSync = !context.force && wm?.cursorValue ? Number(wm.cursorValue) : null;
  const lastSyncMs = parsedLastSync !== null && Number.isFinite(parsedLastSync) ? parsedLastSync : null;
  const requestedStartMs = lastSyncMs !== null ? Math.max(0, lastSyncMs - 5 * 60_000) : context.nowMs - backfillDays * 86_400 * 1000;
  return { globalStartMs: Math.max(minStartMs, requestedStartMs), lastSyncMs };
}

type CursorCollectState = {
  events: CollectedExternalUsageEvent[];
  pagesFetched: number;
  maxSeenMs: number;
};

function appendCursorPageEvents(list: unknown[], membershipType: string | null, nowMs: number, state: CursorCollectState): void {
  for (const item of list) {
    const parsed = parseCursorUsageEvent(item, membershipType, nowMs);
    if (!parsed) continue;
    if (parsed.occurredAtMs > state.maxSeenMs) state.maxSeenMs = parsed.occurredAtMs;
    state.events.push(parsed.event);
  }
}

async function collectCursorChunk(
  fetcher: typeof fetch,
  auth: CursorSessionAuth,
  chunkStart: number,
  chunkEnd: number,
  nowMs: number,
  state: CursorCollectState,
): Promise<{ errorCode: string; errorDetail: string } | null> {
  for (let page = 1; page <= MAX_PAGES_PER_CHUNK; page += 1) {
    const result = await fetchCursorUsagePage(fetcher, auth.cookie, chunkStart, chunkEnd, page);
    if (!result.ok) {
      return { errorCode: result.errorCode, errorDetail: result.errorDetail };
    }

    state.pagesFetched += 1;
    appendCursorPageEvents(result.list, auth.membershipType, nowMs, state);

    const reachedEnd = result.list.length < PAGE_SIZE || (result.totalCount > 0 && page * PAGE_SIZE >= result.totalCount);
    if (reachedEnd) break;
  }
  return null;
}

export type CollectCursorUsageOptions = {
  fetcher?: typeof fetch;
  backfillDays?: number;
};

export async function collectCursorUsage(context: ExternalCollectorRunContext, options: CollectCursorUsageOptions = {}): Promise<ExternalCollectorRunResult> {
  const stateDbPath = await resolveCursorStateDbPath(context.homeDir);
  const auth = await readCursorSessionAuth(stateDbPath);
  if (!auth) {
    return { source: UsageSourceKind.CURSOR, events: [], watermarks: [], filesScanned: 0, skipped: true };
  }
  if (auth.expMs !== null && auth.expMs <= context.nowMs) {
    return {
      source: UsageSourceKind.CURSOR,
      events: [],
      watermarks: [],
      filesScanned: 0,
      skipped: false,
      errorCode: 'CURSOR_AUTH_EXPIRED',
      errorDetail: 'Local Cursor access token is expired',
    };
  }

  const fetcher = options.fetcher ?? fetch;
  const backfillDays = Math.max(1, options.backfillDays ?? DEFAULT_CURSOR_BACKFILL_DAYS);
  const { globalStartMs, lastSyncMs } = resolveCursorStartBounds(context, backfillDays);
  const state: CursorCollectState = { events: [], pagesFetched: 0, maxSeenMs: lastSyncMs ?? 0 };

  for (let chunkStart = globalStartMs; chunkStart < context.nowMs; chunkStart += CHUNK_MS) {
    const chunkEnd = Math.min(context.nowMs, chunkStart + CHUNK_MS);
    const chunkError = await collectCursorChunk(fetcher, auth, chunkStart, chunkEnd, context.nowMs, state);
    if (chunkError) {
      return {
        source: UsageSourceKind.CURSOR,
        events: state.events,
        watermarks: state.maxSeenMs > 0 ? [{ scope: 'api_events', cursorValue: String(state.maxSeenMs) }] : [],
        filesScanned: state.pagesFetched,
        skipped: false,
        errorCode: chunkError.errorCode,
        errorDetail: chunkError.errorDetail,
      };
    }
  }

  return {
    source: UsageSourceKind.CURSOR,
    events: state.events,
    watermarks: state.maxSeenMs > 0 ? [{ scope: 'api_events', cursorValue: String(state.maxSeenMs) }] : [],
    filesScanned: state.pagesFetched,
    skipped: false,
  };
}

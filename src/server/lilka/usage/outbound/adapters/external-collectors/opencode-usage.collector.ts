import type { Database } from 'bun:sqlite';
import { join } from 'node:path';
import type {
  CollectedExternalUsageEvent,
  CollectorWatermarkUpdate,
  ExternalCollectorRunContext,
  ExternalCollectorRunResult,
} from '../../../domain/contracts/usage-external-collector.port';
import { UsageBillingCategory } from '../../../domain/enums/usage-billing-category.enum';
import { UsageSourceKind } from '../../../domain/enums/usage-source-kind.enum';
import {
  asRecord,
  buildCollectedEvent,
  firstDefined,
  firstNonEmptyString,
  normalizeCwd,
  openReadOnlySqlite,
  parseEpochMs,
  positiveNumberOr,
  readNonEmptyString,
  readNonNegativeInt,
} from './collector-file-utils';

type SessionTableName = 'session' | 'session_v2';

type OpenCodeSessionMeta = {
  directory: string | null;
  model: string | null;
};

export type CollectOpenCodeUsageOptions = {
  proxyOnly?: boolean;
  dbPath?: string;
};

export function resolveOpenCodeDbPath(homeDir: string): string {
  return join(homeDir, '.local', 'share', 'opencode', 'opencode.db');
}

function tableExists(db: Database, name: 'message' | 'session_message' | SessionTableName): boolean {
  const row = db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  return Boolean(row);
}

function tableHasColumn(db: Database, table: SessionTableName, column: string): boolean {
  const rows = db.query(`PRAGMA table_info(${table})`).all() as Array<Record<string, unknown>>;
  return rows.some((row) => row.name === column);
}

function loadSessionTable(db: Database, tableName: SessionTableName, target: Map<string, OpenCodeSessionMeta>): void {
  if (!tableExists(db, tableName)) return;
  const hasModel = tableHasColumn(db, tableName, 'model');
  const sql = hasModel ? `SELECT id, directory, model FROM ${tableName}` : `SELECT id, directory FROM ${tableName}`;
  const rows = db.query(sql).all() as Array<Record<string, unknown>>;

  for (const row of rows) {
    const id = readNonEmptyString(row.id);
    if (!id) continue;
    target.set(id, {
      directory: readNonEmptyString(row.directory),
      model: hasModel ? readNonEmptyString(row.model) : null,
    });
  }
}

function loadSessionMetaMap(db: Database): Map<string, OpenCodeSessionMeta> {
  const map = new Map<string, OpenCodeSessionMeta>();
  loadSessionTable(db, 'session', map);
  loadSessionTable(db, 'session_v2', map);
  return map;
}

function isProxyDirectory(dir: string | null | undefined): boolean {
  return typeof dir === 'string' && dir.includes('codex-acp-');
}

function parseSessionModelFallback(sessionModel: string | null): { rawModel: string | null; providerId: string | null } {
  if (!sessionModel) return { rawModel: null, providerId: null };
  try {
    const parsed: unknown = JSON.parse(sessionModel);
    if (typeof parsed === 'string') return { rawModel: readNonEmptyString(parsed), providerId: null };
    const rec = asRecord(parsed);
    return {
      rawModel: readNonEmptyString(rec?.id),
      providerId: readNonEmptyString(rec?.providerID),
    };
  } catch {
    return { rawModel: sessionModel, providerId: null };
  }
}

function extractModelFromRow(obj: Record<string, unknown>, sessionModel: string | null): { rawModel: string; providerId: string } {
  const modelObj = asRecord(obj.model);
  const directModel = firstNonEmptyString(modelObj?.id, obj.modelID);
  const directProvider = firstNonEmptyString(modelObj?.providerID, obj.providerID);
  if (directModel) {
    return { rawModel: directModel, providerId: directProvider ?? 'opencode' };
  }

  const fallback = parseSessionModelFallback(sessionModel);
  return {
    rawModel: fallback.rawModel ?? 'unknown',
    providerId: firstNonEmptyString(directProvider, fallback.providerId) ?? 'opencode',
  };
}

function parseOpenCodePayload(rawData: unknown, requireAssistantRole: boolean): Record<string, unknown> | null {
  if (typeof rawData !== 'string') return null;
  try {
    const obj = asRecord(JSON.parse(rawData));
    if (!obj) return null;
    if (requireAssistantRole && obj.role && obj.role !== 'assistant') return null;
    return obj;
  } catch {
    return null;
  }
}

function extractOpenCodeTokens(obj: Record<string, unknown>): {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
} | null {
  const tokens = asRecord(obj.tokens);
  if (!tokens) return null;

  const cache = asRecord(tokens.cache);
  const inputTokens = readNonNegativeInt(tokens.input);
  const outputTokens = readNonNegativeInt(tokens.output);
  const reasoningTokens = readNonNegativeInt(tokens.reasoning);
  const cacheReadTokens = readNonNegativeInt(cache?.read);
  const cacheWriteTokens = readNonNegativeInt(cache?.write);
  if (inputTokens + outputTokens + reasoningTokens + cacheReadTokens + cacheWriteTokens <= 0) return null;

  return { inputTokens, outputTokens, reasoningTokens, cacheReadTokens, cacheWriteTokens };
}

function parseOpenCodeCosts(rawCost: unknown): { providerCostUsd: number | null; providerChargedUsd: number } {
  const cost = Number(rawCost);
  if (!Number.isFinite(cost) || cost < 0) {
    return { providerCostUsd: null, providerChargedUsd: 0 };
  }
  return { providerCostUsd: cost > 0 ? cost : null, providerChargedUsd: cost };
}

function resolveOpenCodeRowId(row: Record<string, unknown>, sessionId: string | null, timeCreated: number): string {
  return readNonEmptyString(row.id) ?? `${sessionId ?? 'unknown'}:${timeCreated}`;
}

function resolveOpenCodeSessionContext(
  row: Record<string, unknown>,
  sessions: Map<string, OpenCodeSessionMeta>,
  proxyOnly: boolean,
): { sessionId: string | null; sessionMeta: OpenCodeSessionMeta | undefined } | null {
  const sessionId = readNonEmptyString(row.session_id);
  const sessionMeta = sessionId ? sessions.get(sessionId) : undefined;
  return proxyOnly === isProxyDirectory(sessionMeta?.directory) ? { sessionId, sessionMeta } : null;
}

function resolveOpenCodeTimestamp(obj: Record<string, unknown>, timeCreated: number, fallbackNowMs: number): number {
  const timeObj = asRecord(obj.time);
  return parseEpochMs(firstDefined(timeObj?.completed, timeObj?.created, timeCreated), fallbackNowMs);
}

function extractOpenCodePayloadAndTokens(
  rawData: unknown,
  requireAssistantRole: boolean,
): { obj: Record<string, unknown>; tokens: NonNullable<ReturnType<typeof extractOpenCodeTokens>> } | null {
  const obj = parseOpenCodePayload(rawData, requireAssistantRole);
  if (!obj) return null;
  const tokens = extractOpenCodeTokens(obj);
  return tokens ? { obj, tokens } : null;
}

function parseOpenCodeMessageRow(
  row: Record<string, unknown>,
  sessions: Map<string, OpenCodeSessionMeta>,
  source: UsageSourceKind,
  proxyOnly: boolean,
  requireAssistantRole: boolean,
  fallbackNowMs: number,
): CollectedExternalUsageEvent | null {
  const session = resolveOpenCodeSessionContext(row, sessions, proxyOnly);
  if (!session) return null;

  const parsed = extractOpenCodePayloadAndTokens(row.data, requireAssistantRole);
  if (!parsed) return null;

  const { rawModel, providerId } = extractModelFromRow(parsed.obj, session.sessionMeta?.model ?? null);
  const timeCreated = positiveNumberOr(row.time_created, 0);

  return buildCollectedEvent({
    eventKey: `${source}:opencode:${resolveOpenCodeRowId(row, session.sessionId, timeCreated)}`,
    source,
    subProvider: proxyOnly ? 'opencode' : providerId,
    defaultBillingMode: UsageBillingCategory.FREE,
    occurredAtMs: resolveOpenCodeTimestamp(parsed.obj, timeCreated, fallbackNowMs),
    sessionId: session.sessionId,
    cwd: proxyOnly ? null : normalizeCwd(session.sessionMeta?.directory),
    rawModel,
    ...parsed.tokens,
    reasoningIncludedInOutput: false,
    ...parseOpenCodeCosts(parsed.obj.cost),
    tokenAccuracy: 'exact',
  });
}

function collectOpenCodeTableRows(
  rows: Array<Record<string, unknown>>,
  sessions: Map<string, OpenCodeSessionMeta>,
  source: UsageSourceKind,
  proxyOnly: boolean,
  requireAssistantRole: boolean,
  sinceMs: number,
  fallbackNowMs: number,
): { events: CollectedExternalUsageEvent[]; maxCreated: number } {
  const events: CollectedExternalUsageEvent[] = [];
  let maxCreated = sinceMs;

  for (const row of rows) {
    const tc = Number(row.time_created ?? 0) || 0;
    if (tc > maxCreated) maxCreated = tc;
    const event = parseOpenCodeMessageRow(row, sessions, source, proxyOnly, requireAssistantRole, fallbackNowMs);
    if (event) events.push(event);
  }

  return { events, maxCreated };
}

function readWatermarkSinceMs(context: ExternalCollectorRunContext, scope: string): number {
  const wm = context.getWatermark(scope);
  return !context.force && wm?.cursorValue ? Number(wm.cursorValue) || 0 : 0;
}

function collectOpenCodeV2Messages(
  db: Database,
  sessions: Map<string, OpenCodeSessionMeta>,
  context: ExternalCollectorRunContext,
  source: UsageSourceKind,
  proxyOnly: boolean,
): { events: CollectedExternalUsageEvent[]; watermark: CollectorWatermarkUpdate | null; scanned: number } {
  const scope = proxyOnly ? 'opencode_v2_proxy' : 'opencode_v2_direct';
  const sinceMs = readWatermarkSinceMs(context, scope);
  const rows = db
    .query(
      `SELECT id, session_id, time_created, data
       FROM session_message
       WHERE type = 'assistant'
         AND time_created >= ?
         AND data LIKE '%tokens%'
       ORDER BY time_created ASC`,
    )
    .all(sinceMs) as Array<Record<string, unknown>>;

  const collected = collectOpenCodeTableRows(rows, sessions, source, proxyOnly, false, sinceMs, context.nowMs);
  return {
    events: collected.events,
    watermark: collected.maxCreated > 0 ? { scope, cursorValue: String(collected.maxCreated) } : null,
    scanned: rows.length > 0 ? 1 : 0,
  };
}

function collectOpenCodeV1Messages(
  db: Database,
  sessions: Map<string, OpenCodeSessionMeta>,
  context: ExternalCollectorRunContext,
  source: UsageSourceKind,
  proxyOnly: boolean,
  hasSessionMessage: boolean,
): { events: CollectedExternalUsageEvent[]; watermark: CollectorWatermarkUpdate | null; scanned: number } {
  const scope = proxyOnly ? 'opencode_v1_proxy' : 'opencode_v1_direct';
  const sinceMs = readWatermarkSinceMs(context, scope);
  const sql = hasSessionMessage
    ? `SELECT m.id, m.session_id, m.time_created, m.data
       FROM message m
       LEFT JOIN session_message sm ON sm.id = m.id
       WHERE sm.id IS NULL AND m.time_created >= ? AND m.data LIKE '%tokens%'
       ORDER BY m.time_created ASC`
    : `SELECT id, session_id, time_created, data
       FROM message
       WHERE time_created >= ? AND data LIKE '%tokens%'
       ORDER BY time_created ASC`;

  const rows = db.query(sql).all(sinceMs) as Array<Record<string, unknown>>;
  const collected = collectOpenCodeTableRows(rows, sessions, source, proxyOnly, true, sinceMs, context.nowMs);
  return {
    events: collected.events,
    watermark: collected.maxCreated > 0 ? { scope, cursorValue: String(collected.maxCreated) } : null,
    scanned: rows.length > 0 ? 1 : 0,
  };
}

export async function collectOpenCodeUsage(
  context: ExternalCollectorRunContext,
  options: CollectOpenCodeUsageOptions = {},
): Promise<ExternalCollectorRunResult> {
  const proxyOnly = Boolean(options.proxyOnly);
  const source = proxyOnly ? UsageSourceKind.FREE_AUTO : UsageSourceKind.OPENCODE;
  const dbPath = options.dbPath ?? resolveOpenCodeDbPath(context.homeDir);

  const db = await openReadOnlySqlite(dbPath);
  if (!db) {
    return { source, events: [], watermarks: [], filesScanned: 0, skipped: true };
  }

  try {
    const sessions = loadSessionMetaMap(db);
    const events: CollectedExternalUsageEvent[] = [];
    const watermarks: CollectorWatermarkUpdate[] = [];
    let filesScanned = 0;
    const hasSessionMessage = tableExists(db, 'session_message');

    if (hasSessionMessage) {
      const v2 = collectOpenCodeV2Messages(db, sessions, context, source, proxyOnly);
      events.push(...v2.events);
      if (v2.watermark) watermarks.push(v2.watermark);
      filesScanned += v2.scanned;
    }

    if (tableExists(db, 'message')) {
      const v1 = collectOpenCodeV1Messages(db, sessions, context, source, proxyOnly, hasSessionMessage);
      events.push(...v1.events);
      if (v1.watermark) watermarks.push(v1.watermark);
      filesScanned += v1.scanned;
    }

    return { source, events, watermarks, filesScanned, skipped: false };
  } finally {
    db.close();
  }
}

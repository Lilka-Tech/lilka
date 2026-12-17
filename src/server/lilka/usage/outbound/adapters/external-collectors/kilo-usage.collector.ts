import type { Database } from 'bun:sqlite';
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
  firstDefined,
  normalizeCwd,
  openReadOnlySqlite,
  parseEpochMs,
  positiveNumberOr,
  readNonEmptyString,
  readNonNegativeInt,
} from './collector-file-utils';

type SessionTableName = 'session' | 'session_v2';

export type CollectKiloUsageOptions = {
  proxyOnly?: boolean;
  dbPath?: string;
};

export function resolveKiloDbPath(homeDir: string): string {
  return join(homeDir, '.local', 'share', 'kilo', 'kilo.db');
}

function tableExists(db: Database, name: 'message' | SessionTableName): boolean {
  const row = db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  return Boolean(row);
}

function tableHasColumn(db: Database, table: SessionTableName, column: string): boolean {
  const rows = db.query(`PRAGMA table_info(${table})`).all() as Array<Record<string, unknown>>;
  return rows.some((row) => row.name === column);
}

function resolveSessionModelId(sessionModel: string | null): string | null {
  if (!sessionModel) return null;
  try {
    const parsed: unknown = JSON.parse(sessionModel);
    if (typeof parsed === 'string') return readNonEmptyString(parsed);
    const rec = asRecord(parsed);
    return rec ? readNonEmptyString(rec.id) : null;
  } catch {
    return sessionModel;
  }
}

function resolveKiloRawModel(obj: Record<string, unknown>, sessionModel: string | null): string {
  const modelObj = asRecord(obj.model);
  return readNonEmptyString(obj.modelID) ?? readNonEmptyString(modelObj?.id) ?? resolveSessionModelId(sessionModel) ?? 'kilo-auto/free';
}

function parseKiloRowPayload(rawData: unknown): Record<string, unknown> | null {
  if (typeof rawData !== 'string') return null;
  try {
    const obj = asRecord(JSON.parse(rawData));
    if (!obj || (obj.role && obj.role !== 'assistant')) return null;
    return obj;
  } catch {
    return null;
  }
}

function extractKiloTokens(obj: Record<string, unknown>): {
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

function parseKiloCosts(rawCost: unknown): { providerCostUsd: number | null; providerChargedUsd: number } {
  const cost = Number(rawCost);
  if (!Number.isFinite(cost) || cost < 0) {
    return { providerCostUsd: null, providerChargedUsd: 0 };
  }
  return { providerCostUsd: cost > 0 ? cost : null, providerChargedUsd: cost };
}

function resolveKiloRowId(row: Record<string, unknown>, sessionId: string | null, timeCreated: number): string {
  return readNonEmptyString(row.id) ?? `${sessionId ?? 'unknown'}:${timeCreated}`;
}

function parseKiloRow(row: Record<string, unknown>, source: UsageSourceKind, proxyOnly: boolean, fallbackNowMs: number): CollectedExternalUsageEvent | null {
  const obj = parseKiloRowPayload(row.data);
  if (!obj) return null;

  const tokens = extractKiloTokens(obj);
  if (!tokens) return null;

  const timeObj = asRecord(obj.time);
  const timeCreated = positiveNumberOr(row.time_created, 0);
  const sessionId = readNonEmptyString(row.session_id);
  const costs = parseKiloCosts(obj.cost);

  return buildCollectedEvent({
    eventKey: `${source}:kilo:${resolveKiloRowId(row, sessionId, timeCreated)}`,
    source,
    subProvider: proxyOnly ? 'kilo' : (readNonEmptyString(obj.providerID) ?? 'kilo'),
    defaultBillingMode: UsageBillingCategory.FREE,
    occurredAtMs: parseEpochMs(firstDefined(timeObj?.completed, timeObj?.created, timeCreated), fallbackNowMs),
    sessionId,
    cwd: proxyOnly ? null : normalizeCwd(row.directory),
    rawModel: resolveKiloRawModel(obj, readNonEmptyString(row.session_model)),
    ...tokens,
    reasoningIncludedInOutput: false,
    ...costs,
    tokenAccuracy: 'exact',
  });
}

function queryKiloRows(db: Database, proxyOnly: boolean, sinceMs: number): Array<Record<string, unknown>> {
  const hasSessionModel = tableHasColumn(db, 'session', 'model');
  const sessionModelSelect = hasSessionModel ? ', s.model AS session_model' : ', NULL AS session_model';
  const whereDir = proxyOnly ? "s.directory LIKE '%codex-acp-%'" : "(s.directory IS NULL OR s.directory NOT LIKE '%codex-acp-%')";

  return db
    .query(
      `SELECT m.id, m.session_id, m.time_created, m.data, s.directory${sessionModelSelect}
       FROM message m
       LEFT JOIN session s ON s.id = m.session_id
       WHERE ${whereDir}
         AND m.time_created >= ?
         AND m.data LIKE '%tokens%'
       ORDER BY m.time_created ASC`,
    )
    .all(sinceMs) as Array<Record<string, unknown>>;
}

function processKiloRows(
  rows: Array<Record<string, unknown>>,
  source: UsageSourceKind,
  proxyOnly: boolean,
  sinceMs: number,
  nowMs: number,
): { events: CollectedExternalUsageEvent[]; maxCreated: number } {
  const events: CollectedExternalUsageEvent[] = [];
  let maxCreated = sinceMs;

  for (const row of rows) {
    const tc = Number(row.time_created ?? 0) || 0;
    if (tc > maxCreated) maxCreated = tc;
    const event = parseKiloRow(row, source, proxyOnly, nowMs);
    if (event) events.push(event);
  }
  return { events, maxCreated };
}

export async function collectKiloUsage(context: ExternalCollectorRunContext, options: CollectKiloUsageOptions = {}): Promise<ExternalCollectorRunResult> {
  const proxyOnly = Boolean(options.proxyOnly);
  const source = proxyOnly ? UsageSourceKind.FREE_AUTO : UsageSourceKind.KILO;
  const wmScope = proxyOnly ? 'kilo_db_proxy' : 'kilo_db_direct';
  const dbPath = options.dbPath ?? resolveKiloDbPath(context.homeDir);

  const db = await openReadOnlySqlite(dbPath);
  if (!db) {
    return { source, events: [], watermarks: [], filesScanned: 0, skipped: true };
  }

  try {
    if (!tableExists(db, 'message') || !tableExists(db, 'session')) {
      return { source, events: [], watermarks: [], filesScanned: 0, skipped: false };
    }

    const wm = context.getWatermark(wmScope);
    const sinceMs = !context.force && wm?.cursorValue ? Number(wm.cursorValue) || 0 : 0;
    const rows = queryKiloRows(db, proxyOnly, sinceMs);
    const { events, maxCreated } = processKiloRows(rows, source, proxyOnly, sinceMs, context.nowMs);

    return {
      source,
      events,
      watermarks: maxCreated > 0 ? [{ scope: wmScope, cursorValue: String(maxCreated) }] : [],
      filesScanned: rows.length > 0 ? 1 : 0,
      skipped: false,
    };
  } finally {
    db.close();
  }
}

import { join } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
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
  normalizeCwd,
  openReadOnlySqlite,
  parseEpochMs,
  pathExists,
  readNonEmptyString,
  readNonNegativeInt,
} from './collector-file-utils';

const MAX_ZSTD_OUTPUT_BYTES = 32 * 1024 * 1024;

// Providers already counted directly by dedicated collectors must never be double-counted via Zed.
const DEDICATED_PROVIDERS = new Set(['models-proxy', 'anthropic', 'claude', 'cursor', 'kiro', 'antigravity', 'antigravity-acp', 'opencode', 'kilo']);

export async function resolveZedThreadsDbPath(homeDir: string): Promise<string> {
  const macPath = join(homeDir, 'Library', 'Application Support', 'Zed', 'threads', 'threads.db');
  if (await pathExists(macPath)) return macPath;
  const linuxPath = join(homeDir, '.local', 'share', 'zed', 'threads', 'threads.db');
  if (await pathExists(linuxPath)) return linuxPath;
  return macPath;
}

function toUtf8Buffer(data: unknown): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof Uint8Array) return Buffer.from(data);
  return Buffer.from(String(data ?? ''));
}

function decodeThreadPayload(dataType: unknown, data: unknown): Record<string, unknown> | null {
  try {
    const buffer = toUtf8Buffer(data);
    const jsonStr = dataType === 'zstd' ? zstdDecompressSync(buffer, { maxOutputLength: MAX_ZSTD_OUTPUT_BYTES }).toString('utf8') : buffer.toString('utf8');
    return asRecord(JSON.parse(jsonStr));
  } catch {
    return null;
  }
}

function extractUsageEntries(usageMap: unknown): Array<[string, Record<string, unknown>]> {
  if (Array.isArray(usageMap)) {
    const entries: Array<[string, Record<string, unknown>]> = [];
    for (let idx = 0; idx < usageMap.length; idx += 1) {
      const rec = asRecord(usageMap[idx]);
      if (rec) entries.push([String(idx), rec]);
    }
    return entries;
  }

  const mapRec = asRecord(usageMap);
  if (!mapRec) return [];
  if (typeof mapRec.input_tokens === 'number') {
    return [['cumulative', mapRec]];
  }

  const entries: Array<[string, Record<string, unknown>]> = [];
  for (const [key, value] of Object.entries(mapRec)) {
    const rec = asRecord(value);
    if (rec) entries.push([key, rec]);
  }
  return entries;
}

function buildZedUsageEvent(
  key: string,
  usage: Record<string, unknown>,
  meta: { threadId: string; provider: string; rawModel: string; cwd: string | null; occurredAtMs: number },
): CollectedExternalUsageEvent | null {
  const inputTokens = readNonNegativeInt(usage.input_tokens);
  const outputTokens = readNonNegativeInt(usage.output_tokens);
  const cacheReadTokens = readNonNegativeInt(usage.cache_read_input_tokens);
  const cacheWriteTokens = readNonNegativeInt(usage.cache_creation_input_tokens);
  if (inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens <= 0) return null;

  return buildCollectedEvent({
    eventKey: `zed:${meta.threadId}:${key}`,
    source: UsageSourceKind.ZED,
    subProvider: meta.provider,
    defaultBillingMode: UsageBillingCategory.SUBSCRIPTION,
    occurredAtMs: meta.occurredAtMs,
    sessionId: meta.threadId,
    cwd: meta.cwd,
    rawModel: meta.rawModel,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    reasoningTokens: 0,
    reasoningIncludedInOutput: true,
    tokenAccuracy: 'exact',
  });
}

function extractZedThreadMeta(
  thread: Record<string, unknown>,
  threadId: string,
  updatedMs: number,
  fallbackNowMs: number,
): { threadId: string; provider: string; rawModel: string; cwd: string | null; occurredAtMs: number } | null {
  const modelObj = asRecord(firstDefined(thread.model, thread.configured_model));
  const provider = (readNonEmptyString(modelObj?.provider) ?? '').toLowerCase();
  if (!provider || DEDICATED_PROVIDERS.has(provider)) return null;

  return {
    threadId,
    provider,
    rawModel: readNonEmptyString(modelObj?.model) ?? 'unknown',
    cwd: normalizeCwd(firstDefined(thread.worktree_root, thread.cwd)),
    occurredAtMs: updatedMs > 0 ? updatedMs : fallbackNowMs,
  };
}

function parseZedThreadEvents(thread: Record<string, unknown>, threadId: string, updatedMs: number, fallbackNowMs: number): CollectedExternalUsageEvent[] {
  const meta = extractZedThreadMeta(thread, threadId, updatedMs, fallbackNowMs);
  if (!meta) return [];

  const entries = extractUsageEntries(firstDefined(thread.request_token_usage, thread.cumulative_token_usage));
  const events: CollectedExternalUsageEvent[] = [];

  for (const [key, usage] of entries) {
    const event = buildZedUsageEvent(key, usage, meta);
    if (event) events.push(event);
  }
  return events;
}

function processZedThreadRows(
  rows: Array<Record<string, unknown>>,
  context: ExternalCollectorRunContext,
): { events: CollectedExternalUsageEvent[]; watermarks: CollectorWatermarkUpdate[]; filesScanned: number } {
  const events: CollectedExternalUsageEvent[] = [];
  const watermarks: CollectorWatermarkUpdate[] = [];
  let filesScanned = 0;

  for (const row of rows) {
    const threadId = readNonEmptyString(row.id);
    if (!threadId) continue;

    const updatedMs = parseEpochMs(row.updated_at, 0);
    const wm = context.getWatermark(threadId);
    if (!context.force && wm && wm.mtimeMs === updatedMs) continue;

    filesScanned += 1;
    const thread = decodeThreadPayload(row.data_type, row.data);
    if (thread) {
      events.push(...parseZedThreadEvents(thread, threadId, updatedMs, context.nowMs));
    }
    watermarks.push({ scope: threadId, mtimeMs: updatedMs });
  }

  return { events, watermarks, filesScanned };
}

export async function collectZedUsage(context: ExternalCollectorRunContext): Promise<ExternalCollectorRunResult> {
  const dbPath = await resolveZedThreadsDbPath(context.homeDir);
  const db = await openReadOnlySqlite(dbPath);
  if (!db) {
    return { source: UsageSourceKind.ZED, events: [], watermarks: [], filesScanned: 0, skipped: true };
  }

  try {
    const rows = db.query('SELECT id, updated_at, data_type, data FROM threads').all() as Array<Record<string, unknown>>;
    const { events, watermarks, filesScanned } = processZedThreadRows(rows, context);
    return { source: UsageSourceKind.ZED, events, watermarks, filesScanned, skipped: false };
  } catch {
    return { source: UsageSourceKind.ZED, events: [], watermarks: [], filesScanned: 0, skipped: false };
  } finally {
    db.close();
  }
}

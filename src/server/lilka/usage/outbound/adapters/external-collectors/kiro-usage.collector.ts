import type { Stats } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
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
  pathExists,
  positiveNumberOr,
  readBoundedUtf8,
  readNonEmptyString,
  readNonNegativeInt,
} from './collector-file-utils';

const DEFAULT_KIRO_CONTEXT_WINDOW = 200_000;
const CHARS_PER_TOKEN = 4;

export type KiroMessageEstimate = {
  kind: string;
  chars: number;
  cycleNewInput?: number;
  cycleCacheRead?: number;
  cycleOutput?: number;
};

export type KiroJsonlTokenEstimate = {
  assistantCycles: number;
  lastTimestampMs: number | null;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  perMessage: Map<string, KiroMessageEstimate>;
};

type KiroEstimateAccumulator = {
  runningPrefixChars: number;
  pendingNewInputChars: number;
  totalNewInputChars: number;
  totalCacheReadChars: number;
  totalOutputChars: number;
  assistantCycles: number;
  lastTimestampMs: number | null;
  perMessage: Map<string, KiroMessageEstimate>;
};

export function resolveKiroSessionsDir(homeDir: string): string {
  return join(homeDir, '.kiro', 'sessions', 'cli');
}

export async function resolveKiroCliDbPath(homeDir: string): Promise<string> {
  const macPath = join(homeDir, 'Library', 'Application Support', 'kiro-cli', 'data.sqlite3');
  if (await pathExists(macPath)) return macPath;
  const linuxPath = join(homeDir, '.local', 'share', 'kiro-cli', 'data.sqlite3');
  if (await pathExists(linuxPath)) return linuxPath;
  return macPath;
}

function measureThinkingChars(data: unknown): number {
  const thinking = asRecord(data);
  if (!thinking) return 0;
  let chars = typeof thinking.text === 'string' ? thinking.text.length : 0;
  if (Array.isArray(thinking.redactedContent)) {
    chars += Math.round(thinking.redactedContent.length * 0.5);
  }
  return chars;
}

function measureContentItemChars(item: unknown): number {
  const rec = asRecord(item);
  if (!rec) return 0;
  if (rec.kind === 'thinking') return measureThinkingChars(rec.data);
  if (typeof rec.data === 'string') return rec.data.length;
  if (rec.data === null || typeof rec.data !== 'object') return 0;
  try {
    return JSON.stringify(rec.data).length;
  } catch {
    return 0;
  }
}

function measureContentChars(content: unknown): number {
  if (!Array.isArray(content)) return 0;
  let chars = 0;
  for (const item of content) {
    chars += measureContentItemChars(item);
  }
  return chars;
}

function parseKiroJsonlLine(line: string): Record<string, unknown> | null {
  if (!line) return null;
  try {
    return asRecord(JSON.parse(line));
  } catch {
    return null;
  }
}

function recordKiroAssistantCycle(acc: KiroEstimateAccumulator, chars: number, msgId: string | null): void {
  acc.assistantCycles += 1;
  const cycleNewInput = acc.pendingNewInputChars;
  const cycleCacheRead = acc.runningPrefixChars;
  acc.totalNewInputChars += cycleNewInput;
  acc.totalCacheReadChars += cycleCacheRead;
  acc.totalOutputChars += chars;
  acc.runningPrefixChars += acc.pendingNewInputChars + chars;
  acc.pendingNewInputChars = 0;

  if (msgId) {
    acc.perMessage.set(msgId, { kind: 'AssistantMessage', chars, cycleNewInput, cycleCacheRead, cycleOutput: chars });
  }
}

function recordKiroInputMessage(acc: KiroEstimateAccumulator, kind: string, chars: number, msgId: string | null): void {
  acc.pendingNewInputChars += chars;
  if (msgId) acc.perMessage.set(msgId, { kind, chars });
}

function updateKiroLastTimestamp(obj: Record<string, unknown>, data: Record<string, unknown>, acc: KiroEstimateAccumulator): void {
  const ts = firstDefined(asRecord(data.meta)?.timestamp, obj.timestamp);
  if (ts !== undefined) {
    acc.lastTimestampMs = parseEpochMs(ts, acc.lastTimestampMs ?? Date.now());
  }
}

function accumulateKiroJsonlRecord(obj: Record<string, unknown>, acc: KiroEstimateAccumulator): void {
  const kind = readNonEmptyString(obj.kind) ?? '';
  const data = asRecord(obj.data) ?? {};
  const msgId = readNonEmptyString(data.message_id);
  updateKiroLastTimestamp(obj, data, acc);

  const chars = measureContentChars(data.content);
  if (kind === 'Prompt' || kind === 'ToolResults') {
    recordKiroInputMessage(acc, kind, chars, msgId);
    return;
  }

  if (kind === 'AssistantMessage') {
    recordKiroAssistantCycle(acc, chars, msgId);
  }
}

export function estimateKiroJsonlTokens(jsonlText: string): KiroJsonlTokenEstimate {
  const acc: KiroEstimateAccumulator = {
    runningPrefixChars: 0,
    pendingNewInputChars: 0,
    totalNewInputChars: 0,
    totalCacheReadChars: 0,
    totalOutputChars: 0,
    assistantCycles: 0,
    lastTimestampMs: null,
    perMessage: new Map<string, KiroMessageEstimate>(),
  };

  for (const line of jsonlText.split('\n')) {
    const obj = parseKiroJsonlLine(line);
    if (obj) accumulateKiroJsonlRecord(obj, acc);
  }

  return {
    assistantCycles: acc.assistantCycles,
    lastTimestampMs: acc.lastTimestampMs,
    inputTokens: Math.round(acc.totalNewInputChars / CHARS_PER_TOKEN),
    cacheReadTokens: Math.round(acc.totalCacheReadChars / CHARS_PER_TOKEN),
    outputTokens: Math.round(acc.totalOutputChars / CHARS_PER_TOKEN),
    perMessage: acc.perMessage,
  };
}

function sumMeteringCredits(rawMetering: unknown): number {
  if (!Array.isArray(rawMetering)) return 0;
  let total = 0;
  for (const entry of rawMetering) {
    const rec = asRecord(entry);
    const val = Number(rec?.value);
    if (Number.isFinite(val)) total += val;
  }
  return total;
}

function sumTurnMessageChars(
  messageIds: unknown,
  perMessage: Map<string, KiroMessageEstimate>,
): { inputChars: number; cacheChars: number; outputChars: number } {
  let inputChars = 0;
  let cacheChars = 0;
  let outputChars = 0;
  if (!Array.isArray(messageIds)) return { inputChars, cacheChars, outputChars };

  for (const mid of messageIds) {
    if (typeof mid !== 'string') continue;
    const info = perMessage.get(mid);
    if (info?.kind !== 'AssistantMessage') continue;
    inputChars += info.cycleNewInput ?? 0;
    cacheChars += info.cycleCacheRead ?? 0;
    outputChars += info.cycleOutput ?? 0;
  }
  return { inputChars, cacheChars, outputChars };
}

function calibrateCacheTokens(cacheReadTokens: number, ctxPct: number, reqs: number): number {
  if (ctxPct <= 0) return cacheReadTokens;
  const approxCtxTokens = (ctxPct / 100) * DEFAULT_KIRO_CONTEXT_WINDOW;
  const calibratedTotalCache = Math.round(approxCtxTokens * Math.max(1, reqs - 1) * 0.65);
  return calibratedTotalCache > cacheReadTokens ? Math.min(calibratedTotalCache, Math.round(approxCtxTokens * reqs)) : cacheReadTokens;
}

function estimateTurnFallbackTokens(
  turn: Record<string, unknown>,
  ctxPct: number,
  reqs: number,
): { inputTokens: number; outputTokens: number; baseCache: number } {
  const promptLen = positiveNumberOr(turn.user_prompt_length, 0);
  const respLen = positiveNumberOr(turn.assistant_response_length, 0);
  const baseCache = ctxPct > 0 ? Math.round((ctxPct / 100) * DEFAULT_KIRO_CONTEXT_WINDOW * reqs * 0.7) : 0;
  return {
    inputTokens: Math.round(promptLen / CHARS_PER_TOKEN),
    outputTokens: Math.round(respLen / CHARS_PER_TOKEN),
    baseCache,
  };
}

function estimateTurnTokens(
  turn: Record<string, unknown>,
  estimate: KiroJsonlTokenEstimate,
): { inputTokens: number; outputTokens: number; cacheReadTokens: number } {
  const chars = sumTurnMessageChars(turn.message_ids, estimate.perMessage);
  const reqs = Math.max(1, positiveNumberOr(turn.total_request_count, 1));
  const ctxPct = positiveNumberOr(turn.context_usage_percentage, 0);

  const base =
    chars.inputChars + chars.cacheChars + chars.outputChars > 0
      ? {
          inputTokens: Math.round(chars.inputChars / CHARS_PER_TOKEN),
          outputTokens: Math.round(chars.outputChars / CHARS_PER_TOKEN),
          baseCache: Math.round(chars.cacheChars / CHARS_PER_TOKEN),
        }
      : estimateTurnFallbackTokens(turn, ctxPct, reqs);

  return {
    inputTokens: base.inputTokens,
    outputTokens: base.outputTokens,
    cacheReadTokens: calibrateCacheTokens(base.baseCache, ctxPct, reqs),
  };
}

function resolveTurnTokenBreakdown(
  turn: Record<string, unknown>,
  estimate: KiroJsonlTokenEstimate,
): { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; hasNative: boolean } {
  const nativeInput = readNonNegativeInt(turn.input_token_count);
  const nativeOutput = readNonNegativeInt(turn.output_token_count);
  const nativeCacheRead = readNonNegativeInt(turn.cache_read_input_token_count);
  const nativeCacheWrite = readNonNegativeInt(turn.cache_write_input_token_count);

  if (nativeInput + nativeOutput + nativeCacheRead + nativeCacheWrite > 0) {
    return {
      inputTokens: nativeInput,
      outputTokens: nativeOutput,
      cacheReadTokens: nativeCacheRead,
      cacheWriteTokens: nativeCacheWrite,
      hasNative: true,
    };
  }

  return { ...estimateTurnTokens(turn, estimate), cacheWriteTokens: 0, hasNative: false };
}

function hasAnyTurnActivity(
  tokens: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number },
  credits: number,
): boolean {
  return tokens.inputTokens + tokens.outputTokens + tokens.cacheReadTokens + tokens.cacheWriteTokens > 0 || credits > 0;
}

function buildCliTurnEvent(
  turn: Record<string, unknown>,
  index: number,
  ctx: { sessionId: string; cwd: string | null; estimate: KiroJsonlTokenEstimate; meta: Record<string, unknown> | null; combinedMtime: number },
): CollectedExternalUsageEvent | null {
  const credits = sumMeteringCredits(turn.metering_usage);
  const tokens = resolveTurnTokenBreakdown(turn, ctx.estimate);
  if (!hasAnyTurnActivity(tokens, credits)) return null;

  const loopRand = firstDefined(asRecord(turn.loop_id)?.rand, index);
  const timestamp = firstDefined(turn.end_timestamp, ctx.meta?.updated_at, ctx.meta?.created_at);
  return buildCollectedEvent({
    eventKey: `kiro:turn:${ctx.sessionId}:${index}:${String(loopRand)}`,
    source: UsageSourceKind.KIRO,
    subProvider: 'aws-idc',
    defaultBillingMode: UsageBillingCategory.ENTERPRISE,
    occurredAtMs: parseEpochMs(timestamp, ctx.combinedMtime),
    sessionId: ctx.sessionId,
    cwd: ctx.cwd,
    rawModel: readNonEmptyString(turn.model) ?? 'auto',
    inputTokens: tokens.inputTokens,
    outputTokens: tokens.outputTokens,
    cacheReadTokens: tokens.cacheReadTokens,
    cacheWriteTokens: tokens.cacheWriteTokens,
    reasoningTokens: 0,
    reasoningIncludedInOutput: true,
    providerCredits: credits > 0 ? Math.round(credits * 10_000) / 10_000 : null,
    tokenAccuracy: tokens.hasNative ? 'exact' : 'estimated',
  });
}

function buildSessionFallbackEvent(
  sessionId: string,
  cwd: string | null,
  estimate: KiroJsonlTokenEstimate,
  meta: Record<string, unknown> | null,
  combinedMtime: number,
): CollectedExternalUsageEvent[] {
  if (estimate.inputTokens + estimate.cacheReadTokens + estimate.outputTokens === 0) {
    return [];
  }

  const timestamp = firstDefined(meta?.updated_at, meta?.created_at, estimate.lastTimestampMs);
  return [
    buildCollectedEvent({
      eventKey: `kiro:session:${sessionId}`,
      source: UsageSourceKind.KIRO,
      subProvider: readNonEmptyString(meta?.parent_session_id) ? 'aws-idc-subagent' : 'aws-idc',
      defaultBillingMode: UsageBillingCategory.ENTERPRISE,
      occurredAtMs: parseEpochMs(timestamp, combinedMtime),
      sessionId,
      cwd,
      rawModel: 'auto',
      inputTokens: estimate.inputTokens,
      outputTokens: estimate.outputTokens,
      cacheReadTokens: estimate.cacheReadTokens,
      cacheWriteTokens: 0,
      reasoningTokens: 0,
      reasoningIncludedInOutput: true,
      providerCredits: null,
      tokenAccuracy: 'estimated',
    }),
  ];
}

function extractTurnMetadataList(meta: Record<string, unknown> | null): unknown[] | null {
  const convMeta = asRecord(asRecord(meta?.session_state)?.conversation_metadata);
  const turns = convMeta?.user_turn_metadatas;
  return Array.isArray(turns) && turns.length > 0 ? turns : null;
}

function buildEventsFromCliSession(
  sessionId: string,
  estimate: KiroJsonlTokenEstimate,
  meta: Record<string, unknown> | null,
  combinedMtime: number,
): CollectedExternalUsageEvent[] {
  const cwd = normalizeCwd(meta?.cwd);
  const turnMetadatas = extractTurnMetadataList(meta);
  if (!turnMetadatas) {
    return buildSessionFallbackEvent(sessionId, cwd, estimate, meta, combinedMtime);
  }

  const events: CollectedExternalUsageEvent[] = [];
  for (let i = 0; i < turnMetadatas.length; i += 1) {
    const turn = asRecord(turnMetadatas[i]);
    if (!turn) continue;
    const event = buildCliTurnEvent(turn, i, { sessionId, cwd, estimate, meta, combinedMtime });
    if (event) events.push(event);
  }
  return events;
}

async function safeStatRegularFile(filePath: string): Promise<Stats | null> {
  try {
    const fileStat = await stat(filePath);
    return fileStat.isFile() ? fileStat : null;
  } catch {
    return null;
  }
}

async function readOptionalJsonMeta(jsonPath: string, metaStat: Stats | null): Promise<Record<string, unknown> | null> {
  if (!metaStat) return null;
  try {
    const raw = await readBoundedUtf8(jsonPath);
    return raw ? asRecord(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function isCliSessionWatermarkCurrent(context: ExternalCollectorRunContext, sessionId: string, combinedMtime: number, size: number): boolean {
  if (context.force) return false;
  const wm = context.getWatermark(sessionId);
  return Boolean(wm && wm.mtimeMs === combinedMtime && wm.byteOffset === size);
}

async function readSafeBoundedUtf8(filePath: string): Promise<string | null> {
  try {
    return await readBoundedUtf8(filePath);
  } catch {
    return null;
  }
}

async function scanKiroCliSessionFile(
  cliDir: string,
  filename: string,
  context: ExternalCollectorRunContext,
  seenSessions: Set<string>,
): Promise<{ events: CollectedExternalUsageEvent[]; watermark: CollectorWatermarkUpdate } | null> {
  if (!filename.endsWith('.jsonl')) return null;
  const sessionId = filename.slice(0, -6);
  const jsonlPath = join(cliDir, filename);
  const jsonlStat = await safeStatRegularFile(jsonlPath);
  if (!jsonlStat || jsonlStat.size === 0) return null;

  const jsonPath = join(cliDir, `${sessionId}.json`);
  const metaStat = await safeStatRegularFile(jsonPath);
  const combinedMtime = Math.max(Math.round(jsonlStat.mtimeMs), metaStat ? Math.round(metaStat.mtimeMs) : 0);
  seenSessions.add(sessionId);

  if (isCliSessionWatermarkCurrent(context, sessionId, combinedMtime, jsonlStat.size)) return null;

  const jsonlText = await readSafeBoundedUtf8(jsonlPath);
  if (jsonlText === null) return null;

  const estimate = estimateKiroJsonlTokens(jsonlText);
  const meta = await readOptionalJsonMeta(jsonPath, metaStat);
  return {
    events: buildEventsFromCliSession(sessionId, estimate, meta, combinedMtime),
    watermark: { scope: sessionId, mtimeMs: combinedMtime, byteOffset: jsonlStat.size },
  };
}

async function collectKiroCliFiles(
  cliDir: string,
  context: ExternalCollectorRunContext,
  seenSessions: Set<string>,
): Promise<{ events: CollectedExternalUsageEvent[]; watermarks: CollectorWatermarkUpdate[]; filesScanned: number }> {
  let entries: string[];
  try {
    entries = await readdir(cliDir);
  } catch {
    return { events: [], watermarks: [], filesScanned: 0 };
  }

  const events: CollectedExternalUsageEvent[] = [];
  const watermarks: CollectorWatermarkUpdate[] = [];
  let filesScanned = 0;

  for (const filename of entries) {
    const scanned = await scanKiroCliSessionFile(cliDir, filename, context, seenSessions);
    if (!scanned) continue;
    filesScanned += 1;
    events.push(...scanned.events);
    watermarks.push(scanned.watermark);
  }

  return { events, watermarks, filesScanned };
}

function buildKiroV2HistoryEvent(
  entry: unknown,
  index: number,
  meta: { conversationId: string; cwd: string | null; rawModel: string; ctxWin: number; updatedAt: number; nowMs: number },
): CollectedExternalUsageEvent | null {
  const reqMeta = asRecord(asRecord(entry)?.request_metadata);
  if (!reqMeta) return null;

  const inputTokens = Math.round(positiveNumberOr(reqMeta.user_prompt_length, 0) / CHARS_PER_TOKEN);
  const outputTokens = Math.round(positiveNumberOr(reqMeta.response_size, 0) / CHARS_PER_TOKEN);
  const ctxPct = positiveNumberOr(reqMeta.context_usage_percentage, 0);
  const cacheReadTokens = ctxPct > 0 ? Math.round((ctxPct / 100) * Math.min(meta.ctxWin, 200_000) * 0.5) : 0;
  if (inputTokens + outputTokens + cacheReadTokens === 0) return null;

  const reqId = readNonEmptyString(reqMeta.request_id) ?? `${meta.conversationId}:${index}`;
  const timestamp = firstDefined(reqMeta.stream_end_timestamp_ms, reqMeta.request_start_timestamp_ms, meta.updatedAt);
  return buildCollectedEvent({
    eventKey: `kiro:v2:${reqId}`,
    source: UsageSourceKind.KIRO,
    subProvider: 'aws-idc',
    defaultBillingMode: UsageBillingCategory.ENTERPRISE,
    occurredAtMs: parseEpochMs(timestamp, meta.nowMs),
    sessionId: meta.conversationId,
    cwd: meta.cwd,
    rawModel: meta.rawModel,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    reasoningIncludedInOutput: true,
    tokenAccuracy: 'estimated',
  });
}

function parseKiroV2RowJson(rawValue: unknown): Record<string, unknown> | null {
  if (typeof rawValue !== 'string') return null;
  try {
    return asRecord(JSON.parse(rawValue));
  } catch {
    return null;
  }
}

function buildKiroV2RowMeta(
  conversationId: string,
  obj: Record<string, unknown>,
  updatedAt: number,
  nowMs: number,
): { conversationId: string; cwd: string | null; rawModel: string; ctxWin: number; updatedAt: number; nowMs: number } {
  const modelInfo = asRecord(obj.model_info);
  return {
    conversationId,
    cwd: normalizeCwd(firstDefined(obj.cwd, obj.working_directory)),
    rawModel: firstNonEmptyString(modelInfo?.model_id, modelInfo?.model_name) ?? 'auto',
    ctxWin: positiveNumberOr(modelInfo?.context_window_tokens, DEFAULT_KIRO_CONTEXT_WINDOW),
    updatedAt,
    nowMs,
  };
}

function isV2WatermarkCurrent(context: ExternalCollectorRunContext, scope: string, updatedAt: number): boolean {
  if (context.force) return false;
  return context.getWatermark(scope)?.mtimeMs === updatedAt;
}

function parseKiroV2ConversationRow(
  row: Record<string, unknown>,
  context: ExternalCollectorRunContext,
  seenSessions: Set<string>,
): { events: CollectedExternalUsageEvent[]; watermark: CollectorWatermarkUpdate } | null {
  const conversationId = readNonEmptyString(row.conversation_id);
  if (!conversationId || seenSessions.has(conversationId)) return null;

  const updatedAt = positiveNumberOr(row.updated_at, 0);
  const scope = `v2:${conversationId}`;
  if (isV2WatermarkCurrent(context, scope, updatedAt)) return null;

  const obj = parseKiroV2RowJson(row.value);
  if (!obj) return null;

  const meta = buildKiroV2RowMeta(conversationId, obj, updatedAt, context.nowMs);
  const history = Array.isArray(obj.history) ? obj.history : [];
  const events: CollectedExternalUsageEvent[] = [];

  for (let i = 0; i < history.length; i += 1) {
    const event = buildKiroV2HistoryEvent(history[i], i, meta);
    if (event) events.push(event);
  }

  return { events, watermark: { scope, mtimeMs: updatedAt || context.nowMs } };
}

async function collectKiroSqliteV2(
  dbPath: string,
  context: ExternalCollectorRunContext,
  seenSessions: Set<string>,
): Promise<{ hasDb: boolean; events: CollectedExternalUsageEvent[]; watermarks: CollectorWatermarkUpdate[]; filesScanned: number }> {
  const db = await openReadOnlySqlite(dbPath);
  if (!db) return { hasDb: false, events: [], watermarks: [], filesScanned: 0 };

  const events: CollectedExternalUsageEvent[] = [];
  const watermarks: CollectorWatermarkUpdate[] = [];
  let filesScanned = 0;

  try {
    const rows = db.query('SELECT conversation_id, value, created_at, updated_at FROM conversations_v2').all() as Array<Record<string, unknown>>;
    for (const row of rows) {
      const parsed = parseKiroV2ConversationRow(row, context, seenSessions);
      if (!parsed) continue;
      filesScanned += 1;
      events.push(...parsed.events);
      watermarks.push(parsed.watermark);
    }
  } catch {
    // Table conversations_v2 may not exist in older kiro-cli installs.
  } finally {
    db.close();
  }

  return { hasDb: true, events, watermarks, filesScanned };
}

export async function collectKiroUsage(context: ExternalCollectorRunContext): Promise<ExternalCollectorRunResult> {
  const cliDir = resolveKiroSessionsDir(context.homeDir);
  const [hasCliDir, dbPath] = await Promise.all([pathExists(cliDir), resolveKiroCliDbPath(context.homeDir)]);
  const seenSessions = new Set<string>();

  const cliResult = hasCliDir ? await collectKiroCliFiles(cliDir, context, seenSessions) : { events: [], watermarks: [], filesScanned: 0 };
  const sqliteResult = await collectKiroSqliteV2(dbPath, context, seenSessions);

  return {
    source: UsageSourceKind.KIRO,
    events: [...cliResult.events, ...sqliteResult.events],
    watermarks: [...cliResult.watermarks, ...sqliteResult.watermarks],
    filesScanned: cliResult.filesScanned + sqliteResult.filesScanned,
    skipped: !hasCliDir && !sqliteResult.hasDb,
  };
}

import { stat } from 'node:fs/promises';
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
  normalizeCwd,
  parseEpochMs,
  pathExists,
  readBoundedUtf8,
  readNonEmptyString,
  readNonNegativeInt,
  walkFiles,
} from './collector-file-utils';

type TokenTotals = {
  input: number;
  cached: number;
  output: number;
  reasoning: number;
};

type CodexSessionState = {
  sessionId: string | null;
  cwd: string | null;
  currentModel: string;
  prevTotal: TokenTotals;
  turnIndex: number;
};

export function resolveCodexSessionDirs(homeDir: string): string[] {
  return [join(homeDir, '.codex', 'sessions'), join(homeDir, '.codex', 'archived_sessions')];
}

function computeTokenDelta(info: Record<string, unknown>, prevTotal: TokenTotals): { delta: TokenTotals; nextTotal: TokenTotals } | null {
  const last = asRecord(info.last_token_usage);
  if (last) {
    const cached = readNonNegativeInt(last.cached_input_tokens);
    const rawIn = readNonNegativeInt(last.input_tokens);
    const delta: TokenTotals = {
      input: Math.max(0, rawIn - cached),
      cached,
      output: readNonNegativeInt(last.output_tokens),
      reasoning: readNonNegativeInt(last.reasoning_output_tokens),
    };
    return { delta, nextTotal: prevTotal };
  }

  const tot = asRecord(info.total_token_usage);
  if (!tot) return null;

  const cached = readNonNegativeInt(tot.cached_input_tokens);
  const input = Math.max(0, readNonNegativeInt(tot.input_tokens) - cached);
  const output = readNonNegativeInt(tot.output_tokens);
  const reasoning = readNonNegativeInt(tot.reasoning_output_tokens);
  const delta: TokenTotals = {
    input: Math.max(0, input - prevTotal.input),
    cached: Math.max(0, cached - prevTotal.cached),
    output: Math.max(0, output - prevTotal.output),
    reasoning: Math.max(0, reasoning - prevTotal.reasoning),
  };
  return { delta, nextTotal: { input, cached, output, reasoning } };
}

function parseCodexLine(line: string): { type: unknown; timestamp: unknown; payload: Record<string, unknown> } | null {
  if (!line) return null;
  try {
    const obj = asRecord(JSON.parse(line));
    const payload = asRecord(obj?.payload);
    if (!obj || !payload) return null;
    return { type: obj.type, timestamp: obj.timestamp, payload };
  } catch {
    return null;
  }
}

function applyCodexMetadataUpdate(type: unknown, payload: Record<string, unknown>, state: CodexSessionState): boolean {
  if (type === 'session_meta') {
    state.sessionId = readNonEmptyString(payload.id) ?? state.sessionId;
    state.cwd = normalizeCwd(payload.cwd) ?? state.cwd;
    state.currentModel = readNonEmptyString(payload.model) ?? state.currentModel;
    return true;
  }
  if (type === 'turn_context') {
    state.currentModel = readNonEmptyString(payload.model) ?? state.currentModel;
    state.cwd = normalizeCwd(payload.cwd) ?? state.cwd;
    return true;
  }
  return false;
}

function buildCodexTokenEvent(
  payload: Record<string, unknown>,
  timestamp: unknown,
  filePath: string,
  mtimeMs: number,
  state: CodexSessionState,
): CollectedExternalUsageEvent | null {
  if (payload.type !== 'token_count') return null;
  const info = asRecord(payload.info);
  if (!info) return null;

  const computed = computeTokenDelta(info, state.prevTotal);
  if (!computed) return null;
  state.prevTotal = computed.nextTotal;

  const { input, cached, output, reasoning } = computed.delta;
  if (input + cached + output + reasoning <= 0) return null;

  const idx = state.turnIndex;
  state.turnIndex += 1;

  return buildCollectedEvent({
    eventKey: `codex:${state.sessionId ?? filePath}:${idx}`,
    source: UsageSourceKind.CODEX,
    subProvider: 'openai',
    defaultBillingMode: UsageBillingCategory.SUBSCRIPTION,
    occurredAtMs: parseEpochMs(timestamp, mtimeMs),
    sessionId: state.sessionId,
    cwd: state.cwd,
    rawModel: state.currentModel,
    inputTokens: input,
    outputTokens: output,
    cacheReadTokens: cached,
    cacheWriteTokens: 0,
    reasoningTokens: reasoning,
    reasoningIncludedInOutput: true,
    tokenAccuracy: 'exact',
  });
}

function parseCodexSessionFile(raw: string, filePath: string, mtimeMs: number): CollectedExternalUsageEvent[] {
  const state: CodexSessionState = {
    sessionId: null,
    cwd: null,
    currentModel: 'unknown',
    prevTotal: { input: 0, cached: 0, output: 0, reasoning: 0 },
    turnIndex: 0,
  };
  const events: CollectedExternalUsageEvent[] = [];

  for (const line of raw.split('\n')) {
    const parsed = parseCodexLine(line);
    if (!parsed) continue;
    if (applyCodexMetadataUpdate(parsed.type, parsed.payload, state)) continue;
    if (parsed.type !== 'event_msg') continue;

    const event = buildCodexTokenEvent(parsed.payload, parsed.timestamp, filePath, mtimeMs, state);
    if (event) events.push(event);
  }

  return events;
}

async function scanCodexFile(
  filePath: string,
  context: ExternalCollectorRunContext,
): Promise<{ events: CollectedExternalUsageEvent[]; watermark: CollectorWatermarkUpdate } | null> {
  let fileStat: Awaited<ReturnType<typeof stat>>;
  try {
    fileStat = await stat(filePath);
  } catch {
    return null;
  }
  if (!fileStat.isFile()) return null;

  const mtimeMs = Math.round(fileStat.mtimeMs);
  const wm = context.getWatermark(filePath);
  if (!context.force && wm && wm.mtimeMs === mtimeMs && wm.byteOffset === fileStat.size) return null;

  let raw: string | null;
  try {
    raw = await readBoundedUtf8(filePath);
  } catch {
    return null;
  }
  if (raw === null) return null;

  return {
    events: parseCodexSessionFile(raw, filePath, mtimeMs),
    watermark: { scope: filePath, mtimeMs, byteOffset: fileStat.size },
  };
}

async function resolveExistingCodexDirs(homeDir: string): Promise<string[]> {
  const candidates = resolveCodexSessionDirs(homeDir);
  const checks = await Promise.all(candidates.map(async (dir) => ({ dir, exists: await pathExists(dir) })));
  return checks.filter((entry) => entry.exists).map((entry) => entry.dir);
}

export async function collectCodexUsage(context: ExternalCollectorRunContext): Promise<ExternalCollectorRunResult> {
  const dirs = await resolveExistingCodexDirs(context.homeDir);
  if (dirs.length === 0) {
    return { source: UsageSourceKind.CODEX, events: [], watermarks: [], filesScanned: 0, skipped: true };
  }

  const events: CollectedExternalUsageEvent[] = [];
  const watermarks: CollectorWatermarkUpdate[] = [];
  let filesScanned = 0;

  for (const dir of dirs) {
    const files = await walkFiles(dir, (_, name) => name.endsWith('.jsonl'));
    for (const filePath of files) {
      const scanned = await scanCodexFile(filePath, context);
      if (!scanned) continue;
      filesScanned += 1;
      events.push(...scanned.events);
      watermarks.push(scanned.watermark);
    }
  }

  return { source: UsageSourceKind.CODEX, events, watermarks, filesScanned, skipped: false };
}

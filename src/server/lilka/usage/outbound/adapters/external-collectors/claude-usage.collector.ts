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
  firstDefined,
  firstNonEmptyString,
  normalizeCwd,
  parseEpochMs,
  pathExists,
  readBoundedUtf8,
  readNonEmptyString,
  readNonNegativeInt,
  walkFiles,
} from './collector-file-utils';

const BEDROCK_PREFIX_PATTERN = /^(global|us|eu|apac)\./i;

type ParsedClaudeLine = {
  requestKey: string;
  event: CollectedExternalUsageEvent;
};

export function resolveClaudeProjectsDir(homeDir: string): string {
  return join(homeDir, '.claude', 'projects');
}

function extractCacheWriteTokens(usage: Record<string, unknown>): { cacheWriteTokens: number; cacheWrite1hTokens: number } {
  const cacheCreation = asRecord(usage.cache_creation);
  const cacheWrite1hTokens = readNonNegativeInt(cacheCreation?.ephemeral_1h_input_tokens);
  const cacheWrite5m = readNonNegativeInt(cacheCreation?.ephemeral_5m_input_tokens);
  const cacheWriteTotal = readNonNegativeInt(usage.cache_creation_input_tokens);
  const cacheWriteTokens = cacheWrite5m > 0 || cacheWrite1hTokens > 0 ? cacheWrite5m : cacheWriteTotal;
  return { cacheWriteTokens, cacheWrite1hTokens };
}

function parseClaudeRecord(line: string): Record<string, unknown> | null {
  if (!line || !line.includes('"usage"')) return null;
  try {
    return asRecord(JSON.parse(line));
  } catch {
    return null;
  }
}

function extractClaudeTokens(usage: Record<string, unknown>): {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cacheWrite1hTokens: number;
  reasoningTokens: number;
} | null {
  const inputTokens = readNonNegativeInt(usage.input_tokens);
  const outputTokens = readNonNegativeInt(usage.output_tokens);
  const cacheReadTokens = readNonNegativeInt(usage.cache_read_input_tokens);
  const { cacheWriteTokens, cacheWrite1hTokens } = extractCacheWriteTokens(usage);
  if (inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens + cacheWrite1hTokens === 0) return null;

  const outputDetails = asRecord(usage.output_tokens_details);
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    cacheWrite1hTokens,
    reasoningTokens: readNonNegativeInt(outputDetails?.thinking_tokens),
  };
}

function resolveClaudeRequestKey(obj: Record<string, unknown>, message: Record<string, unknown> | null, filePath: string, fallbackIndex: number): string {
  const direct = firstNonEmptyString(obj.requestId, message?.id);
  if (direct) return direct;
  const uuid = readNonEmptyString(obj.uuid) ?? filePath;
  return `${uuid}:${fallbackIndex}`;
}

function parseClaudeJsonlLine(line: string, filePath: string, mtimeMs: number, fallbackIndex: number): ParsedClaudeLine | null {
  const obj = parseClaudeRecord(line);
  if (!obj) return null;

  const message = asRecord(obj.message);
  const usage = asRecord(firstDefined(message?.usage, obj.usage));
  const rawModel = firstNonEmptyString(message?.model, obj.requestedModel);
  if (!usage || !rawModel || rawModel === '<synthetic>') return null;

  const tokens = extractClaudeTokens(usage);
  if (!tokens) return null;

  const requestKey = resolveClaudeRequestKey(obj, message, filePath, fallbackIndex);
  const event = buildCollectedEvent({
    eventKey: `claude:${requestKey}`,
    source: UsageSourceKind.CLAUDE,
    subProvider: BEDROCK_PREFIX_PATTERN.test(rawModel) ? 'bedrock' : 'anthropic',
    defaultBillingMode: UsageBillingCategory.ENTERPRISE,
    occurredAtMs: parseEpochMs(obj.timestamp, mtimeMs),
    sessionId: readNonEmptyString(obj.sessionId),
    cwd: normalizeCwd(obj.cwd),
    rawModel,
    ...tokens,
    reasoningIncludedInOutput: true,
    tokenAccuracy: 'exact',
  });

  return { requestKey, event };
}

function mergeClaudeRequestSnapshot(existing: CollectedExternalUsageEvent | undefined, next: CollectedExternalUsageEvent): CollectedExternalUsageEvent {
  if (existing && next.outputTokens < existing.outputTokens) return existing;
  return {
    ...next,
    cwd: next.cwd ?? existing?.cwd ?? null,
    projectName: next.projectName ?? existing?.projectName ?? null,
  };
}

function parseClaudeJsonlFile(raw: string, filePath: string, mtimeMs: number): CollectedExternalUsageEvent[] {
  const byRequestId = new Map<string, CollectedExternalUsageEvent>();
  let fallbackIndex = 0;

  for (const line of raw.split('\n')) {
    const parsed = parseClaudeJsonlLine(line, filePath, mtimeMs, fallbackIndex);
    if (!parsed) continue;
    fallbackIndex += 1;
    byRequestId.set(parsed.requestKey, mergeClaudeRequestSnapshot(byRequestId.get(parsed.requestKey), parsed.event));
  }

  return [...byRequestId.values()];
}

async function scanClaudeFile(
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
    events: parseClaudeJsonlFile(raw, filePath, mtimeMs),
    watermark: { scope: filePath, mtimeMs, byteOffset: fileStat.size },
  };
}

export async function collectClaudeUsage(context: ExternalCollectorRunContext): Promise<ExternalCollectorRunResult> {
  const root = resolveClaudeProjectsDir(context.homeDir);
  if (!(await pathExists(root))) {
    return { source: UsageSourceKind.CLAUDE, events: [], watermarks: [], filesScanned: 0, skipped: true };
  }

  const files = await walkFiles(root, (_, name) => name.endsWith('.jsonl'));
  const events: CollectedExternalUsageEvent[] = [];
  const watermarks: CollectorWatermarkUpdate[] = [];
  let filesScanned = 0;

  for (const filePath of files) {
    const scanned = await scanClaudeFile(filePath, context);
    if (!scanned) continue;
    filesScanned += 1;
    events.push(...scanned.events);
    watermarks.push(scanned.watermark);
  }

  return { source: UsageSourceKind.CLAUDE, events, watermarks, filesScanned, skipped: false };
}

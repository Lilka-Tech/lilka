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

const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-2.5-flash';

export function resolveGeminiTmpDir(homeDir: string): string {
  return join(homeDir, '.gemini', 'tmp');
}

function extractFromJsonChatFile(raw: string): { sessionId: string | null; cwd: string | null; messages: unknown[] } {
  try {
    const obj = asRecord(JSON.parse(raw));
    if (!obj) return { sessionId: null, cwd: null, messages: [] };
    return {
      sessionId: readNonEmptyString(obj.sessionId),
      cwd: normalizeCwd(obj.cwd),
      messages: Array.isArray(obj.messages) ? obj.messages : [],
    };
  } catch {
    return { sessionId: null, cwd: null, messages: [] };
  }
}

function extractFromJsonlChatFile(raw: string): { sessionId: string | null; cwd: string | null; messages: unknown[] } {
  const messages: unknown[] = [];
  let sessionId: string | null = null;
  let cwd: string | null = null;

  for (const line of raw.split('\n')) {
    if (!line) continue;
    let obj: Record<string, unknown> | null = null;
    try {
      obj = asRecord(JSON.parse(line));
    } catch {
      continue;
    }
    if (!obj) continue;
    sessionId = readNonEmptyString(obj.sessionId) ?? sessionId;
    cwd = normalizeCwd(obj.cwd) ?? cwd;
    if (obj.tokens) messages.push(obj);
    if (Array.isArray(obj.messages)) messages.push(...obj.messages);
  }

  return { sessionId, cwd, messages };
}

function extractMessagesFromChatFile(raw: string, isJson: boolean): { sessionId: string | null; cwd: string | null; messages: unknown[] } {
  return isJson ? extractFromJsonChatFile(raw) : extractFromJsonlChatFile(raw);
}

function buildGeminiMessageEvent(
  rawMessage: unknown,
  index: number,
  ctx: { sessionId: string | null; cwd: string | null; filePath: string; mtimeMs: number },
): CollectedExternalUsageEvent | null {
  const message = asRecord(rawMessage);
  const tokens = asRecord(message?.tokens);
  if (!message || !tokens) return null;

  const rawInput = readNonNegativeInt(tokens.input);
  const outputTokens = readNonNegativeInt(tokens.output);
  const cacheReadTokens = readNonNegativeInt(tokens.cached);
  const reasoningTokens = readNonNegativeInt(tokens.thoughts);
  if (rawInput + outputTokens + cacheReadTokens + reasoningTokens <= 0) return null;

  const messageId = readNonEmptyString(message.id) ?? String(index);
  return buildCollectedEvent({
    eventKey: `gemini-cli:${ctx.sessionId ?? ctx.filePath}:${messageId}`,
    source: UsageSourceKind.GEMINI_CLI,
    subProvider: 'google',
    defaultBillingMode: UsageBillingCategory.FREE,
    occurredAtMs: parseEpochMs(message.timestamp, ctx.mtimeMs),
    sessionId: ctx.sessionId,
    cwd: normalizeCwd(message.cwd) ?? ctx.cwd,
    rawModel: readNonEmptyString(message.model) ?? DEFAULT_GEMINI_FALLBACK_MODEL,
    inputTokens: Math.max(0, rawInput - cacheReadTokens),
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens: 0,
    reasoningTokens,
    reasoningIncludedInOutput: false,
    tokenAccuracy: 'exact',
  });
}

function parseGeminiCliChatFile(raw: string, filePath: string, mtimeMs: number): CollectedExternalUsageEvent[] {
  const { sessionId, cwd, messages } = extractMessagesFromChatFile(raw, filePath.endsWith('.json'));
  const events: CollectedExternalUsageEvent[] = [];

  for (let i = 0; i < messages.length; i += 1) {
    const event = buildGeminiMessageEvent(messages[i], i, { sessionId, cwd, filePath, mtimeMs });
    if (event) events.push(event);
  }
  return events;
}

export async function collectGeminiCliUsage(context: ExternalCollectorRunContext): Promise<ExternalCollectorRunResult> {
  const root = resolveGeminiTmpDir(context.homeDir);
  if (!(await pathExists(root))) {
    return { source: UsageSourceKind.GEMINI_CLI, events: [], watermarks: [], filesScanned: 0, skipped: true };
  }

  const files = await walkFiles(
    root,
    (fp, name) => (fp.includes('/chats/') || fp.includes('\\chats\\')) && (name.endsWith('.json') || name.endsWith('.jsonl')),
  );
  const events: CollectedExternalUsageEvent[] = [];
  const watermarks: CollectorWatermarkUpdate[] = [];
  let filesScanned = 0;

  for (const filePath of files) {
    let fileStat: Awaited<ReturnType<typeof stat>>;
    try {
      fileStat = await stat(filePath);
    } catch {
      continue;
    }
    if (!fileStat.isFile()) continue;

    const mtimeMs = Math.round(fileStat.mtimeMs);
    const wm = context.getWatermark(filePath);
    if (!context.force && wm && wm.mtimeMs === mtimeMs && wm.byteOffset === fileStat.size) continue;

    filesScanned += 1;
    let raw: string | null;
    try {
      raw = await readBoundedUtf8(filePath);
    } catch {
      continue;
    }
    if (raw === null) continue;

    events.push(...parseGeminiCliChatFile(raw, filePath, mtimeMs));
    watermarks.push({ scope: filePath, mtimeMs, byteOffset: fileStat.size });
  }

  return { source: UsageSourceKind.GEMINI_CLI, events, watermarks, filesScanned, skipped: false };
}

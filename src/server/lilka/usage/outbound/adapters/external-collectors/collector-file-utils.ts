import { Database } from 'bun:sqlite';
import type { Dirent } from 'node:fs';
import { access, open, readdir } from 'node:fs/promises';
import { basename, join, normalize } from 'node:path';
import type { CollectedExternalUsageEvent } from '../../../domain/contracts/usage-external-collector.port';
import type { UsageBillingCategory } from '../../../domain/enums/usage-billing-category.enum';
import type { UsageSourceKind } from '../../../domain/enums/usage-source-kind.enum';

export const MAX_COLLECTOR_FILE_READ_BYTES = 32 * 1024 * 1024;
const MAX_EVENT_KEY_LENGTH = 256;
const MAX_RAW_MODEL_LENGTH = 200;
const MAX_SESSION_ID_LENGTH = 160;
const MAX_SUB_PROVIDER_LENGTH = 80;

const ERROR_REDACTION_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1[redacted]@'],
  [/\bAuthorization\s*:\s*[^\r\n,;]+/gi, 'Authorization: [redacted]'],
  [/\bSet-Cookie\s*:\s*[^\r\n]+/gi, 'Set-Cookie: [redacted]'],
  [/\bCookie\s*:\s*[^\r\n]+/gi, 'Cookie: [redacted]'],
  [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]'],
  [/WorkosCursorSessionToken=[^\s;]+/gi, 'WorkosCursorSessionToken=[redacted]'],
  [/([?&](?:api_key|token|secret|access_token|refresh_token)=)[^&#\s]+/gi, '$1[redacted]'],
  [/((?:"|')?\b(?:access_token|refresh_token|client_secret|api_key|password|secret)\b(?:"|')?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/gi, '$1[redacted]'],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*)?/g, '[redacted-jwt]'],
  [/\bsk-[A-Za-z0-9_-]{8,}/g, '[redacted-key]'],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[redacted-key]'],
  [/\bAIza[0-9A-Za-z_-]{16,}/g, '[redacted-key]'],
  [/\b(?:ghp|gho)_[A-Za-z0-9]{16,}/g, '[redacted-key]'],
];

export type FileSliceResult = {
  text: string;
  newOffset: number;
  size: number;
  mtimeMs: number;
};

export function pathExists(filePath: string): Promise<boolean> {
  if (!filePath) return Promise.resolve(false);
  return access(filePath).then(
    () => true,
    () => false,
  );
}

export async function walkFiles(dir: string, predicate?: (fullPath: string, entryName: string) => boolean): Promise<string[]> {
  const out: string[] = [];
  if (!dir || !(await pathExists(dir))) return out;

  const stack: string[] = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    let entries: Dirent[];
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && (!predicate || predicate(fullPath, entry.name))) {
        out.push(fullPath);
      }
    }
  }

  return out;
}

function finalizeSliceWithoutNewline(slice: Buffer, offset: number, bytesRead: number, size: number, mtimeMs: number, wasCapped: boolean): FileSliceResult {
  if (wasCapped) {
    return { text: '', newOffset: offset, size, mtimeMs };
  }
  const raw = slice.toString('utf8');
  try {
    JSON.parse(raw);
    return { text: raw, newOffset: offset + bytesRead, size, mtimeMs };
  } catch {
    return { text: '', newOffset: offset, size, mtimeMs };
  }
}

export async function readFileSliceUtf8(filePath: string, offset = 0, maxBytes = MAX_COLLECTOR_FILE_READ_BYTES): Promise<FileSliceResult> {
  const handle = await open(filePath, 'r');
  try {
    const fileStat = await handle.stat();
    const mtimeMs = Math.round(fileStat.mtimeMs);
    if (!fileStat.isFile()) {
      return { text: '', newOffset: offset, size: 0, mtimeMs };
    }
    if (fileStat.size <= offset) {
      return { text: '', newOffset: fileStat.size, size: fileStat.size, mtimeMs };
    }

    const remaining = fileStat.size - offset;
    const length = Math.min(remaining, maxBytes);
    const buffer = Buffer.allocUnsafe(length);
    const { bytesRead } = await handle.read(buffer, 0, length, offset);
    const slice = buffer.subarray(0, bytesRead);

    // Advance only up to the last newline so partial trailing lines are cleanly retried next sync.
    const lastNewline = slice.lastIndexOf(0x0a);
    if (lastNewline < 0) {
      return finalizeSliceWithoutNewline(slice, offset, bytesRead, fileStat.size, mtimeMs, remaining > maxBytes);
    }

    return {
      text: slice.subarray(0, lastNewline + 1).toString('utf8'),
      newOffset: offset + lastNewline + 1,
      size: fileStat.size,
      mtimeMs,
    };
  } finally {
    await handle.close();
  }
}

export async function readBoundedUtf8(filePath: string, maxBytes = MAX_COLLECTOR_FILE_READ_BYTES): Promise<string | null> {
  const handle = await open(filePath, 'r');
  try {
    const fileStat = await handle.stat();
    if (!fileStat.isFile()) return null;
    if (fileStat.size === 0) return '';
    const length = Math.min(fileStat.size, maxBytes);
    const buffer = Buffer.allocUnsafe(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

export async function openReadOnlySqlite(dbPath: string | null | undefined): Promise<Database | null> {
  if (!dbPath || !(await pathExists(dbPath))) return null;
  try {
    return new Database(dbPath, { readonly: true });
  } catch {
    return null;
  }
}

export function normalizeCwd(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const normalized = normalize(trimmed).replace(/[/\\]+$/, '');
  if (!normalized) {
    return trimmed.startsWith('/') ? '/' : null;
  }
  if (normalized === '.' || normalized === '..') return null;
  return normalized.slice(0, 512);
}

export function projectBasename(cwd: unknown): string | null {
  const normalized = normalizeCwd(cwd);
  if (!normalized || normalized === '/') return null;
  const base = basename(normalized);
  return base && base !== '.' && base !== '/' ? base.slice(0, 120) : null;
}

function normalizeNumericEpoch(num: number): number | null {
  if (!Number.isFinite(num)) return null;
  if (num > 1e12) return Math.round(num);
  if (num > 1e9) return Math.round(num * 1000);
  return null;
}

export function parseEpochMsOrNull(val: unknown): number | null {
  if (typeof val === 'number') return normalizeNumericEpoch(val);
  if (typeof val !== 'string' || !val.trim()) return null;
  const fromNum = normalizeNumericEpoch(Number(val));
  if (fromNum !== null) return fromNum;
  const parsed = Date.parse(val);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseEpochMs(val: unknown, fallbackMs = Date.now()): number {
  return parseEpochMsOrNull(val) ?? fallbackMs;
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function firstNonEmptyString(...values: unknown[]): string | null {
  for (const value of values) {
    const str = readNonEmptyString(value);
    if (str) return str;
  }
  return null;
}

export function firstDefined(...values: unknown[]): unknown {
  for (const value of values) {
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

export function positiveNumberOr(value: unknown, fallback: number): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

export function readNonNegativeInt(value: unknown): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
}

export function sanitizeErrorDetail(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : fallback;
  let cleaned = raw;
  for (const [pattern, replacement] of ERROR_REDACTION_RULES) {
    cleaned = cleaned.replace(pattern, replacement);
  }
  const normalized = cleaned.trim();
  return (normalized || fallback).slice(0, 180);
}

function boundNullableString(value: string | null, maxLength: number): string | null {
  const trimmed = readNonEmptyString(value);
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

export type BuildCollectedEventInput = {
  eventKey: string;
  source: UsageSourceKind;
  subProvider: string | null;
  defaultBillingMode: UsageBillingCategory;
  occurredAtMs: number;
  sessionId: string | null;
  cwd: string | null;
  rawModel: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  cacheWrite1hTokens?: number;
  reasoningTokens?: number;
  reasoningIncludedInOutput: boolean;
  providerCredits?: number | null;
  providerCostUsd?: number | null;
  providerChargedUsd?: number | null;
  tokenAccuracy: 'exact' | 'estimated';
};

export function buildCollectedEvent(input: BuildCollectedEventInput): CollectedExternalUsageEvent {
  const normalizedCwd = normalizeCwd(input.cwd);
  const inputTokens = readNonNegativeInt(input.inputTokens);
  const outputTokens = readNonNegativeInt(input.outputTokens);
  const cacheReadTokens = readNonNegativeInt(input.cacheReadTokens);
  const cacheWriteTokens = readNonNegativeInt(input.cacheWriteTokens);
  const cacheWrite1hTokens = readNonNegativeInt(input.cacheWrite1hTokens);
  const reasoningTokens = readNonNegativeInt(input.reasoningTokens);
  const totalTokens =
    inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens + cacheWrite1hTokens + (input.reasoningIncludedInOutput ? 0 : reasoningTokens);

  return {
    eventKey: (readNonEmptyString(input.eventKey) ?? input.eventKey).slice(0, MAX_EVENT_KEY_LENGTH),
    source: input.source,
    subProvider: boundNullableString(input.subProvider, MAX_SUB_PROVIDER_LENGTH),
    defaultBillingMode: input.defaultBillingMode,
    occurredAtMs: input.occurredAtMs,
    sessionId: boundNullableString(input.sessionId, MAX_SESSION_ID_LENGTH),
    cwd: normalizedCwd,
    projectName: projectBasename(normalizedCwd),
    rawModel: (readNonEmptyString(input.rawModel) ?? 'unknown').slice(0, MAX_RAW_MODEL_LENGTH),
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    cacheWrite1hTokens,
    reasoningTokens,
    reasoningIncludedInOutput: input.reasoningIncludedInOutput,
    totalTokens,
    providerCredits: input.providerCredits ?? null,
    providerCostUsd: input.providerCostUsd ?? null,
    providerChargedUsd: input.providerChargedUsd ?? null,
    tokenAccuracy: input.tokenAccuracy,
  };
}

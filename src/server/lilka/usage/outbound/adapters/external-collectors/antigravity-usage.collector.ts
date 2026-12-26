import type { Dirent } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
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
  parseEpochMs,
  pathExists,
  readFileSliceUtf8,
  readNonEmptyString,
  readNonNegativeInt,
} from './collector-file-utils';

export function resolveAntigravityRoots(homeDir: string): string[] {
  return [join(homeDir, '.gemini', 'antigravity-acp'), join(homeDir, '.gemini', 'antigravity'), join(homeDir, '.gemini', 'antigravity-cli')];
}

function parsePlannerRecord(line: string): Record<string, unknown> | null {
  if (!line || !line.includes('PLANNER_RESPONSE')) return null;
  try {
    const obj = asRecord(JSON.parse(line));
    return obj && obj.type === 'PLANNER_RESPONSE' ? obj : null;
  } catch {
    return null;
  }
}

function parsePlannerResponseLine(
  line: string,
  meta: { appDirName: string; conversationId: string; startOffset: number; lineIndex: number; fallbackMtimeMs: number },
): CollectedExternalUsageEvent | null {
  const obj = parsePlannerRecord(line);
  if (!obj) return null;

  const inputTokens = readNonNegativeInt(obj.input_tokens);
  const cacheReadTokens = readNonNegativeInt(obj.cache_read_tokens);
  const outputTokens = readNonNegativeInt(obj.output_tokens);
  if (inputTokens + cacheReadTokens + outputTokens <= 0) return null;

  const stepIndex = obj.step_index != null ? String(obj.step_index) : `off_${meta.startOffset}_${meta.lineIndex}`;
  return buildCollectedEvent({
    eventKey: `antigravity:${meta.appDirName}:${meta.conversationId}:${stepIndex}`,
    source: UsageSourceKind.ANTIGRAVITY,
    subProvider: meta.appDirName,
    defaultBillingMode: UsageBillingCategory.SUBSCRIPTION,
    occurredAtMs: parseEpochMs(obj.created_at, meta.fallbackMtimeMs),
    sessionId: meta.conversationId,
    cwd: normalizeCwd(firstDefined(obj.cwd, obj.workspace_path)),
    rawModel: readNonEmptyString(obj.model) ?? 'unknown',
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    reasoningIncludedInOutput: true,
    tokenAccuracy: 'exact',
  });
}

function parseAntigravityTranscriptSlice(
  text: string,
  appDirName: string,
  conversationId: string,
  startOffset: number,
  fallbackMtimeMs: number,
): CollectedExternalUsageEvent[] {
  const events: CollectedExternalUsageEvent[] = [];
  let lineIndex = 0;

  for (const line of text.split('\n')) {
    const event = parsePlannerResponseLine(line, { appDirName, conversationId, startOffset, lineIndex, fallbackMtimeMs });
    if (!event) continue;
    lineIndex += 1;
    events.push(event);
  }

  return events;
}

function hasValidByteWatermark(byteOffset: number | null | undefined, fileSize: number): byteOffset is number {
  return typeof byteOffset === 'number' && Number.isFinite(byteOffset) && fileSize >= byteOffset;
}

function resolveTranscriptStartOffset(context: ExternalCollectorRunContext, transcriptPath: string, fileSize: number, mtimeMs: number): number | null {
  if (context.force) return 0;
  const wm = context.getWatermark(transcriptPath);
  const startOffset = wm && hasValidByteWatermark(wm.byteOffset, fileSize) ? wm.byteOffset : 0;
  return wm && wm.mtimeMs === mtimeMs && startOffset === fileSize ? null : startOffset;
}

async function scanAntigravityConversation(
  brainDir: string,
  appDirName: string,
  conversationId: string,
  context: ExternalCollectorRunContext,
): Promise<{ events: CollectedExternalUsageEvent[]; watermark: CollectorWatermarkUpdate } | null> {
  const transcriptPath = join(brainDir, conversationId, '.system_generated', 'logs', 'transcript.jsonl');
  let fileStat: Awaited<ReturnType<typeof stat>>;
  try {
    fileStat = await stat(transcriptPath);
  } catch {
    return null;
  }
  if (!fileStat.isFile()) return null;

  const startOffset = resolveTranscriptStartOffset(context, transcriptPath, fileStat.size, Math.round(fileStat.mtimeMs));
  if (startOffset === null) return null;

  const slice = await readFileSliceUtf8(transcriptPath, startOffset);
  const events = slice.text ? parseAntigravityTranscriptSlice(slice.text, appDirName, conversationId, startOffset, slice.mtimeMs) : [];
  return {
    events,
    watermark: { scope: transcriptPath, mtimeMs: slice.mtimeMs, byteOffset: slice.newOffset },
  };
}

async function collectAntigravityRoot(
  root: string,
  context: ExternalCollectorRunContext,
): Promise<{ found: boolean; events: CollectedExternalUsageEvent[]; watermarks: CollectorWatermarkUpdate[]; filesScanned: number }> {
  const brainDir = join(root, 'brain');
  if (!(await pathExists(brainDir))) {
    return { found: false, events: [], watermarks: [], filesScanned: 0 };
  }

  let convDirs: Dirent[];
  try {
    convDirs = await readdir(brainDir, { withFileTypes: true });
  } catch {
    return { found: true, events: [], watermarks: [], filesScanned: 0 };
  }

  const appDirName = basename(root);
  const events: CollectedExternalUsageEvent[] = [];
  const watermarks: CollectorWatermarkUpdate[] = [];
  let filesScanned = 0;

  for (const entry of convDirs) {
    if (!entry.isDirectory()) continue;
    const scanned = await scanAntigravityConversation(brainDir, appDirName, entry.name, context);
    if (!scanned) continue;
    filesScanned += 1;
    events.push(...scanned.events);
    watermarks.push(scanned.watermark);
  }

  return { found: true, events, watermarks, filesScanned };
}

export async function collectAntigravityUsage(context: ExternalCollectorRunContext): Promise<ExternalCollectorRunResult> {
  const roots = resolveAntigravityRoots(context.homeDir);
  const events: CollectedExternalUsageEvent[] = [];
  const watermarks: CollectorWatermarkUpdate[] = [];
  let filesScanned = 0;
  let foundAnyRoot = false;

  for (const root of roots) {
    const rootResult = await collectAntigravityRoot(root, context);
    if (rootResult.found) foundAnyRoot = true;
    events.push(...rootResult.events);
    watermarks.push(...rootResult.watermarks);
    filesScanned += rootResult.filesScanned;
  }

  return {
    source: UsageSourceKind.ANTIGRAVITY,
    events,
    watermarks,
    filesScanned,
    skipped: !foundAnyRoot,
  };
}

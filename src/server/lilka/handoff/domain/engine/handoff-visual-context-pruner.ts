import type { HandoffTurnHistoryEntry } from '../contracts/handoff-cognition.port';

const HARD_MAX_INLINE_SCREENSHOTS = 2;
const DEFAULT_MAX_SUMMARY_LINES = 24;

export interface PrunedVisualContext {
  readonly compactedHistory: HandoffTurnHistoryEntry[];
  readonly summaries: string[];
  readonly summaryBlock: string;
  readonly retainedScreenshotCount: number;
  readonly droppedScreenshotCount: number;
}

function compactText(value: string | undefined, maxLen: number): string {
  if (!value) return '';
  const singleLine = value.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxLen) return singleLine;
  return `${singleLine.slice(0, maxLen - 1)}…`;
}

function formatHistoryLine(entry: HandoffTurnHistoryEntry): string {
  const parts: string[] = [];
  if (entry.userPrompt) parts.push(`user="${compactText(entry.userPrompt, 80)}"`);
  if (entry.actionSummary) parts.push(compactText(entry.actionSummary, 100));
  if (entry.resultSummary) parts.push(`-> ${compactText(entry.resultSummary, 100)}`);
  if (typeof entry.sceneDiff === 'number') parts.push(`scene_diff=${entry.sceneDiff.toFixed(2)}`);
  const body = parts.length > 0 ? parts.join(' ') : 'observation';
  return `[step ${entry.step}] ${body}`;
}

/**
 * Enforces the visual context budget: AT MOST 2 most recent screenshots remain
 * inline in the turn history while all earlier visual turns are compacted into
 * 1-line chronological summaries to keep prompts small and preserve KV-cache prefix.
 */
export function pruneVisualContext(
  history: readonly HandoffTurnHistoryEntry[],
  options?: { maxScreenshots?: number; maxSummaryLines?: number },
): PrunedVisualContext {
  const maxScreenshots = Math.max(0, Math.min(options?.maxScreenshots ?? HARD_MAX_INLINE_SCREENSHOTS, HARD_MAX_INLINE_SCREENSHOTS));
  const maxSummaryLines = Math.max(1, options?.maxSummaryLines ?? DEFAULT_MAX_SUMMARY_LINES);

  const visualIndices: number[] = [];
  for (let i = 0; i < history.length; i += 1) {
    if (history[i].frameJpegBase64) visualIndices.push(i);
  }

  const keptVisualIndices = new Set(maxScreenshots > 0 ? visualIndices.slice(-maxScreenshots) : []);
  let droppedScreenshotCount = 0;
  const summaries: string[] = [];

  const compactedHistory: HandoffTurnHistoryEntry[] = history.map((entry, index) => {
    const hasScreenshot = Boolean(entry.frameJpegBase64);
    const keepScreenshot = hasScreenshot && keptVisualIndices.has(index);
    if (hasScreenshot && !keepScreenshot) {
      droppedScreenshotCount += 1;
    }
    summaries.push(formatHistoryLine(entry));
    if (keepScreenshot) return entry;
    if (!hasScreenshot) return entry;
    return {
      ...entry,
      frameJpegBase64: null,
    };
  });

  const boundedSummaries = summaries.slice(-maxSummaryLines);
  const summaryBlock = boundedSummaries.length > 0 ? `Chronological action history:\n${boundedSummaries.join('\n')}` : '';

  return {
    compactedHistory,
    summaries: boundedSummaries,
    summaryBlock,
    retainedScreenshotCount: keptVisualIndices.size,
    droppedScreenshotCount,
  };
}

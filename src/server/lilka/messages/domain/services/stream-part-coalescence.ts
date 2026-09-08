import type { JournalPart } from '@/server/lilka/execution-traces/application/services/execution-journal.service';
import type { MessageStreamChunk, StoredStreamPart } from '@/server/shared/types/message-generation.type';
import { appendNarrativeText } from '@/shared/helpers/narrative-text.helper';

const EPHEMERAL_STREAM_PART_TYPES = new Set([
  'finish',
  'finish-step',
  'context-usage',
  'acp-commands',
  'provider-fallback',
  'generation-interrupted',
  'conversation-created',
  'context-compacted',
  'context-compaction-started',
  'context-compaction-completed',
  'context-compaction-failed',
  'error',
  'stream-event',
  'step-start',
  'step-done',
  'quality-gate-result',
]);

export function filterPersistableStreamParts(parts: StoredStreamPart[]): StoredStreamPart[] {
  return parts.filter((part) => !EPHEMERAL_STREAM_PART_TYPES.has(part.type));
}

function toolInputScore(input: unknown): number {
  if (input === undefined || input === null) return 0;
  if (typeof input === 'string') {
    const normalized = input.trim();
    if (!normalized || normalized === '{}' || normalized === 'null') return 0;
    return normalized.length;
  }
  if (typeof input === 'object' && !Array.isArray(input)) {
    return Object.keys(input as Record<string, unknown>).length;
  }
  return 1;
}

export function mergeToolCallStreamParts(parts: StoredStreamPart[]): StoredStreamPart[] {
  const bestById = new Map<string, StoredStreamPart>();
  for (const part of parts) {
    if (part.type !== 'tool-call' || !part.toolCallId) continue;
    const toolCallId = String(part.toolCallId);
    const existing = bestById.get(toolCallId);
    if (!existing || toolInputScore(part.input) > toolInputScore((existing as { input?: unknown }).input)) {
      bestById.set(toolCallId, part);
    }
  }
  if (bestById.size === 0) return parts;

  const seen = new Set<string>();
  const merged: StoredStreamPart[] = [];
  for (const part of parts) {
    if (part.type === 'tool-call' && part.toolCallId) {
      const toolCallId = String(part.toolCallId);
      if (seen.has(toolCallId)) continue;
      seen.add(toolCallId);
      merged.push(bestById.get(toolCallId) ?? part);
      continue;
    }
    merged.push(part);
  }
  return merged;
}

export function mergePersistableStreamParts(parts: StoredStreamPart[]): StoredStreamPart[] {
  return mergeReasoningStreamParts(mergeToolCallStreamParts(filterPersistableStreamParts(parts)));
}

export { appendNarrativeText };

export function narrativePartText(part: StoredStreamPart | MessageStreamChunk): string {
  const record = part as Record<string, unknown>;
  const text = record.text ?? record.textDelta ?? record.delta;
  return typeof text === 'string' ? text : '';
}

export function isReasoningPartType(type: string): boolean {
  return type === 'reasoning-delta' || type === 'reasoning';
}

export function mergeReasoningStreamParts(parts: StoredStreamPart[]): StoredStreamPart[] {
  const merged: StoredStreamPart[] = [];
  for (const part of parts) {
    if (!isReasoningPartType(part.type)) {
      merged.push(part);
      continue;
    }
    const text = narrativePartText(part).trim();
    if (!text) continue;
    const previous = merged.at(-1);
    if (previous && isReasoningPartType(previous.type)) {
      const combined = `${narrativePartText(previous)}${text}`;
      merged[merged.length - 1] = { type: 'reasoning-delta', text: combined };
      continue;
    }
    merged.push({ type: 'reasoning-delta', text });
  }
  return merged;
}

export function coalesceJournalPart(last: JournalPart | undefined, chunk: MessageStreamChunk): JournalPart | null {
  if (!last || !isReasoningPartType(last.type) || !isReasoningPartType(chunk.type)) return null;
  const incoming = narrativePartText(chunk);
  if (!incoming) return last;
  const combined = `${narrativePartText(last.payload as StoredStreamPart)}${incoming}`;
  return {
    ...last,
    payload: { type: 'reasoning-delta', text: combined },
  };
}

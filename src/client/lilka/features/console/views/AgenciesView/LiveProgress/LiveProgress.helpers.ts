import { t as uiText } from '@/client/lilka/i18n';
export type ProgressKind =
  | 'text-delta'
  | 'reasoning'
  | 'reasoning-delta'
  | 'tool-call'
  | 'tool-result'
  | 'tool-error'
  | 'step-start'
  | 'step-done'
  | 'quality-gate-result'
  | 'finish'
  | 'finish-step'
  | 'stream-event'
  | 'provider-fallback'
  | 'conversation-created'
  | 'subagent-start'
  | 'subagent-done'
  | 'question'
  | 'answer'
  | 'error';

export interface LiveProgressLine {
  id: string;
  kind: ProgressKind;
  stepName?: string;
  agentName?: string;
  text?: string;
  toolName?: string;
  payload?: unknown;
  attempt?: number;
  passed?: boolean;
  metadata?: Record<string, unknown>;
}

export interface LiveProgressRecord {
  stepName: string;
  parentStepId?: string | null;
}

export interface LiveProgressLane {
  key: string;
  title: string;
  subtitle?: string;
  lines: LiveProgressLine[];
}

const MAX_LIVE_VALUE_BYTES = 16 * 1024;

function boundLiveText(value: string): string {
  const encoded = new TextEncoder().encode(value);
  if (encoded.byteLength <= MAX_LIVE_VALUE_BYTES) return value;
  return utf8Suffix(value, MAX_LIVE_VALUE_BYTES);
}

function serializedBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function utf8Suffix(value: string, maxBytes: number): string {
  const encoded = new TextEncoder().encode(value);
  if (encoded.byteLength <= maxBytes) return value;
  let offset = encoded.byteLength - maxBytes;
  while (offset < encoded.byteLength && (encoded[offset] & 0xc0) === 0x80) offset += 1;
  return new TextDecoder('utf-8', { fatal: true }).decode(encoded.slice(offset));
}

function boundLivePayload(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (typeof value === 'string') return boundLiveText(value);
  try {
    const serialized = JSON.stringify(value);
    const byteLength = new TextEncoder().encode(serialized).byteLength;
    if (byteLength <= MAX_LIVE_VALUE_BYTES) return value;
    const base = { truncated: true, byteLength, preview: '' };
    let low = 0;
    let high = MAX_LIVE_VALUE_BYTES;
    let preview = '';
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const candidate = utf8Suffix(serialized, middle);
      if (serializedBytes({ ...base, preview: candidate }) <= MAX_LIVE_VALUE_BYTES) {
        preview = candidate;
        low = middle + 1;
      } else high = middle - 1;
    }
    return { ...base, preview };
  } catch {
    return '[unserializable payload]';
  }
}

export function toLiveProgressLine(raw: unknown): LiveProgressLine | null {
  if (!raw || typeof raw !== 'object') return null;
  const event = raw as Record<string, unknown>;
  const rawKind = typeof event.type === 'string' ? event.type : null;
  const kind = rawKind;
  if (!kind || kind === 'done') return null;
  if (
    ![
      'text-delta',
      'reasoning',
      'reasoning-delta',
      'tool-call',
      'tool-result',
      'tool-error',
      'step-start',
      'step-done',
      'quality-gate-result',
      'finish',
      'finish-step',
      'stream-event',
      'provider-fallback',
      'conversation-created',
      'subagent-start',
      'subagent-done',
      'subagent-text-delta',
      'subagent-tool-call',
      'subagent-tool-result',
      'subagent-tool-error',
      'subagent-question',
      'subagent-answer',
      'subagent-error',
      'error',
    ].includes(kind)
  ) {
    return null;
  }
  const normalizedKind = (
    kind === 'reasoning-delta' ? 'reasoning' : kind.startsWith('subagent-') && !['subagent-start', 'subagent-done'].includes(kind) ? kind.slice(9) : kind
  ) as ProgressKind;
  // Timeline rebuilds use synthetic IDs while live events use transport UUIDs.
  // Step identity is task + step + attempt (+ visit when supplied), not transport.
  const structuralId =
    ['step-start', 'step-done'].includes(kind) && typeof event.taskId === 'string' && typeof event.stepId === 'string'
      ? `step:${event.taskId}:${event.stepId}:${event.attempt ?? 1}:${event.stepVisitId ?? ''}:${kind}`
      : null;
  return {
    id:
      structuralId ??
      (typeof event.id === 'string'
        ? event.id
        : `${typeof event.taskId === 'string' ? event.taskId : 'task'}:${typeof event.sequence === 'number' ? event.sequence : `${normalizedKind}:${event.createdAt ?? ''}`}`),
    kind: normalizedKind,
    stepName: typeof event.stepName === 'string' ? event.stepName : undefined,
    agentName: typeof event.agentName === 'string' ? event.agentName : undefined,
    text:
      typeof event.text === 'string'
        ? event.text
        : typeof event.textDelta === 'string'
          ? event.textDelta
          : typeof event.delta === 'string'
            ? event.delta
            : typeof event.message === 'string'
              ? event.message
              : typeof event.error === 'string'
                ? event.error
                : event.error && typeof event.error === 'object' && typeof (event.error as { message?: unknown }).message === 'string'
                  ? ((event.error as { message: string }).message ?? undefined)
                  : undefined,
    toolName: typeof event.toolName === 'string' ? event.toolName : undefined,
    payload: boundLivePayload(event.result ?? event.output ?? event.args ?? event.input ?? event.error),
    attempt: typeof event.attempt === 'number' ? event.attempt : undefined,
    passed: typeof event.passed === 'boolean' ? event.passed : undefined,
    metadata: boundLivePayload(event) as Record<string, unknown>,
  };
}

const lineByteCache = new WeakMap<LiveProgressLine, number>();
export function boundLiveProgressLines(lines: LiveProgressLine[]): LiveProgressLine[] {
  let bytes = 0;
  let start = lines.length;
  while (start > 0 && lines.length - start < 256) {
    const line = lines[start - 1];
    let size = lineByteCache.get(line);
    if (size === undefined) {
      size = serializedBytes(line);
      lineByteCache.set(line, size);
    }
    if (bytes + size > 240 * 1024) break;
    bytes += size;
    start--;
  }
  if (!start) return lines;
  return [
    { id: 'durable-progress-window', kind: 'stream-event', text: uiText('chat.history.preview.deferred'), metadata: { presentationDeferred: true } },
    ...lines.slice(start),
  ];
}

export function appendLiveProgressLine(current: LiveProgressLine[], next: LiveProgressLine): LiveProgressLine[] {
  if (current.some((line) => line.id === next.id)) return current;
  const previous = current.at(-1);
  if (
    previous &&
    (next.kind === 'text-delta' || next.kind === 'reasoning') &&
    previous.kind === next.kind &&
    previous.stepName === next.stepName &&
    previous.agentName === next.agentName
  ) {
    const combined = `${previous.text ?? ''}${next.text ?? ''}`;
    const bounded = boundLiveText(combined);
    return boundLiveProgressLines([...current.slice(0, -1), { ...previous, text: bounded, metadata: next.metadata }]);
  }
  const boundedNext = next.text ? { ...next, text: boundLiveText(next.text) } : next;
  return boundLiveProgressLines([...current, boundedNext]);
}

export function buildLiveProgressLanes(
  lines: LiveProgressLine[],
  records: LiveProgressRecord[],
): { mainLane: LiveProgressLane; parallelLanes: LiveProgressLane[] } {
  const parallelStepNames = new Set(records.filter((record) => record.parentStepId).map((record) => record.stepName));
  const mainLane: LiveProgressLane = { key: 'main', title: uiText('components.main.flow.15541c'), lines: [] };
  const parallelLaneMap = new Map<string, LiveProgressLane>();
  const currentAttemptByStepName = new Map<string, number>();

  for (const line of lines) {
    if (line.kind === 'step-start' && line.stepName && line.attempt) {
      currentAttemptByStepName.set(line.stepName, line.attempt);
    }

    const isParallel = line.stepName ? parallelStepNames.has(line.stepName) : false;
    if (!isParallel) {
      mainLane.lines.push(line);
      continue;
    }

    const inferredAttempt = line.attempt ?? (line.stepName ? currentAttemptByStepName.get(line.stepName) : undefined);
    const key = `${line.stepName ?? 'parallel'}:${inferredAttempt ?? 'current'}`;
    const existing = parallelLaneMap.get(key);
    if (existing) {
      existing.lines.push(line);
      continue;
    }

    parallelLaneMap.set(key, {
      key,
      title: line.stepName ?? uiText('components.parallel.step.aec3e8'),
      subtitle: inferredAttempt ? uiText('console.attempt.46eb3f', { value0: inferredAttempt }) : undefined,
      lines: [line],
    });
  }

  return { mainLane, parallelLanes: [...parallelLaneMap.values()] };
}

export function stringifyProgressPayload(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

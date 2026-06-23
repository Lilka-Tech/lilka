export type ProgressKind =
  | 'text-delta'
  | 'reasoning'
  | 'reasoning-delta'
  | 'tool-call'
  | 'tool-result'
  | 'step-start'
  | 'step-done'
  | 'quality-gate-result'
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

export function toLiveProgressLine(raw: unknown): LiveProgressLine | null {
  if (!raw || typeof raw !== 'object') return null;
  const event = raw as Record<string, unknown>;
  const kind = typeof event.type === 'string' ? (event.type as ProgressKind | 'done') : null;
  if (!kind || kind === 'done') return null;
  if (!['text-delta', 'reasoning', 'reasoning-delta', 'tool-call', 'tool-result', 'step-start', 'step-done', 'quality-gate-result', 'error'].includes(kind)) {
    return null;
  }
  const normalizedKind = kind === 'reasoning-delta' ? 'reasoning' : kind;
  return {
    id: `${normalizedKind}:${Date.now()}:${Math.random().toString(36).slice(2)}`,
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
    payload: event.result ?? event.output ?? event.args ?? event.input,
    attempt: typeof event.attempt === 'number' ? event.attempt : undefined,
    passed: typeof event.passed === 'boolean' ? event.passed : undefined,
  };
}

export function appendLiveProgressLine(current: LiveProgressLine[], next: LiveProgressLine): LiveProgressLine[] {
  const previous = current.at(-1);
  if (
    previous &&
    (next.kind === 'text-delta' || next.kind === 'reasoning') &&
    previous.kind === next.kind &&
    previous.stepName === next.stepName &&
    previous.agentName === next.agentName
  ) {
    return [...current.slice(0, -1), { ...previous, text: `${previous.text ?? ''}${next.text ?? ''}` }];
  }
  return [...current, next];
}

export function buildLiveProgressLanes(
  lines: LiveProgressLine[],
  records: LiveProgressRecord[],
): { mainLane: LiveProgressLane; parallelLanes: LiveProgressLane[] } {
  const parallelStepNames = new Set(records.filter((record) => record.parentStepId).map((record) => record.stepName));
  const mainLane: LiveProgressLane = { key: 'main', title: 'Fluxo principal', lines: [] };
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
      title: line.stepName ?? 'Step paralelo',
      subtitle: inferredAttempt ? `tentativa ${inferredAttempt}` : undefined,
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

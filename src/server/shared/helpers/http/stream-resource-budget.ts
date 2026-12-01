import { boundedJsonByteLength } from '@/server/shared/helpers/bounded-json-byte-length';
import { transportOwnerUsage } from '@/server/shared/helpers/http/transport-budget-state';
export class StreamCapacityError extends Error {
  readonly code = 'STREAM_CAPACITY_EXCEEDED';
}

/** Conservative retained-payload accounting shared by journal and live channels. */
export class StreamResourceBudget {
  private used = 0;
  private peak = 0;
  constructor(readonly maxBytes = 16 * 1024 * 1024) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error('Invalid stream budget');
  }
  reserve(bytes: number): () => void {
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > this.maxBytes - this.used)
      throw new StreamCapacityError(`Stream retained-byte budget exceeded: ${this.used}+${bytes}>${this.maxBytes}`);
    this.used += bytes;
    this.peak = Math.max(this.peak, this.used);
    let active = true;
    return () => {
      if (active) {
        active = false;
        this.used -= bytes;
      }
    };
  }
  snapshot() {
    return {
      usedBytes: this.used,
      peakBytes: this.peak,
      maxBytes: this.maxBytes,
    };
  }
}

export const desktopStreamBudget = new StreamResourceBudget(32 * 1024 * 1024);
export const transportStreamBudget = new StreamResourceBudget(16 * 1024 * 1024);
export const contextSourceBudget = new StreamResourceBudget(32 * 1024 * 1024);

export function waitForStreamOperation<T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) {
    void operation.catch(() => undefined);
    return Promise.reject(signal.reason ?? new Error('Stream cancelled'));
  }
  if (!signal) return operation;
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener('abort', abort);
      reject(signal.reason ?? new Error('Stream cancelled'));
    };
    signal.addEventListener('abort', abort, { once: true });
    operation.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', abort);
        reject(error);
      },
    );
  });
}

export const channelStreamBudget = new StreamResourceBudget(8 * 1024 * 1024);
export const journalStreamBudget = new StreamResourceBudget(4 * 1024 * 1024);
export const conversationLiveBudget = new StreamResourceBudget(4 * 1024 * 1024);
export const replayStreamBudget = new StreamResourceBudget(16 * 1024 * 1024);
export const runRetentionBudget = new StreamResourceBudget(32 * 1024 * 1024);

/** Reserve aggregate and stage atomically; include conservative string/object/closure allowance. */
export function reserveStreamBytes(stage: StreamResourceBudget, bytes: number, override?: StreamResourceBudget): () => void {
  if (override) return override.reserve(bytes);
  const releaseGlobal = desktopStreamBudget.reserve(bytes);
  try {
    const releaseStage = stage.reserve(bytes);
    return () => {
      releaseStage();
      releaseGlobal();
    };
  } catch (error) {
    releaseGlobal();
    throw error;
  }
}

/** Charges complete run transcript copies and partial text, without silently truncating durable history. */
export class StreamRunRetention {
  private readonly releases: Array<() => void> = [];
  private bytes = 0;
  private reserved = 0;
  constructor(
    private readonly maxBytes = 8 * 1024 * 1024,
    private readonly budget?: StreamResourceBudget,
  ) {}
  retainBytes(bytes: number): void {
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw new StreamCapacityError('Invalid retained-byte allowance');
    this.reserve(bytes);
  }
  retain(value: unknown): void {
    this.reserve(boundedJsonByteLength(value, Math.max(0, Math.floor((this.maxBytes - this.bytes - 256) / 4))) * 4 + 256);
  }
  append<T extends { type: string }>(parts: T[], part: T): void {
    const record = part as unknown as Record<string, unknown>;
    const previous = parts.at(-1) as unknown as Record<string, unknown> | undefined;
    const text = record.text ?? record.textDelta;
    const oldText = previous?.text ?? previous?.textDelta;
    const narrative = ['text-delta', 'text', 'reasoning-delta', 'reasoning'].includes(part.type);
    const oldStreamKey = (previous?.journalSource as Record<string, unknown> | undefined)?.streamKey;
    const streamKey = (record.journalSource as Record<string, unknown> | undefined)?.streamKey;
    if (
      oldStreamKey === streamKey &&
      narrative &&
      previous?.type === part.type &&
      typeof text === 'string' &&
      typeof oldText === 'string' &&
      oldText.length + text.length <= 16384
    ) {
      this.reserve(Buffer.byteLength(text) * 4 + 64);
      const source = record.journalSource as Record<string, unknown> | undefined;
      const oldSource = previous.journalSource as Record<string, unknown> | undefined;
      const merged = {
        ...previous,
        ...(typeof record.text === 'string' ? { text: oldText + text } : { textDelta: oldText + text }),
        ...(source && oldSource
          ? {
              journalSource: {
                ...oldSource,
                sourceEnd: source.sourceEnd,
                textEnd: source.textEnd,
              },
            }
          : {}),
      };
      parts[parts.length - 1] = merged as unknown as T;
    } else {
      this.retain(part);
      parts.push(part);
    }
  }
  private reserve(bytes: number) {
    if (bytes > this.maxBytes - this.bytes)
      throw new StreamCapacityError(`Run transcript retention exceeds ${this.maxBytes} bytes; confirmed prefix remains in execution journal`);
    const target = Math.min(this.maxBytes, Math.ceil((this.bytes + bytes) / 65536) * 65536);
    if (target > this.reserved) {
      const release = reserveStreamBytes(runRetentionBudget, target - this.reserved, this.budget);
      this.releases.push(release);
      this.reserved = target;
    }
    this.bytes += bytes;
  }
  snapshot() {
    return {
      retainedBytes: this.bytes,
      reservedBytes: this.reserved,
      maxBytes: this.maxBytes,
    };
  }
  clear(): void {
    for (const release of this.releases.splice(0)) release();
    this.bytes = 0;
    this.reserved = 0;
  }
}

export function streamResourceSnapshot(observerOwnerId?: string) {
  return {
    aggregate: desktopStreamBudget.snapshot(),
    transport: { ...transportStreamBudget.snapshot(), ...transportOwnerUsage(observerOwnerId) },
    contextSource: contextSourceBudget.snapshot(),
    dialogue: dialogueResourceSnapshot(),
    channels: channelStreamBudget.snapshot(),
    conversationLive: conversationLiveBudget.snapshot(),
    journal: journalStreamBudget.snapshot(),
    replay: replayStreamBudget.snapshot(),
    runRetention: runRetentionBudget.snapshot(),
    spoolBytes: 0,
    accounting: 'conservative serialized payload plus string/object/closure allowance, not measured physical heap',
  };
}

export const dialogueStreamBudget = new StreamResourceBudget(8 * 1024 * 1024);
let liveDialogueScopes = 0;
let liveDialogueQuestions = 0;

/** Payload ownership accounting, not measured heap; retained until the owner settles and closes. */
export class DialogueScopeRetention {
  private readonly releases = new Set<() => void>();
  private closed = false;
  constructor() {
    if (liveDialogueScopes >= 1024) throw new StreamCapacityError('Dialogue live scope limit exceeded');
    const release = reserveStreamBytes(dialogueStreamBudget, 512);
    liveDialogueScopes++;
    this.releases.add(() => {
      release();
      liveDialogueScopes--;
    });
  }
  retain(bytes: number): () => void {
    if (this.closed) throw new StreamCapacityError('Dialogue scope is closed');
    const release = reserveStreamBytes(dialogueStreamBudget, bytes);
    let active = true;
    const owned = () => {
      if (active) {
        active = false;
        this.releases.delete(owned);
        release();
      }
    };
    this.releases.add(owned);
    return owned;
  }
  question(bytes: number): () => void {
    if (liveDialogueQuestions >= 1024) throw new StreamCapacityError('Dialogue live question limit exceeded');
    const release = this.retain(bytes);
    liveDialogueQuestions++;
    let active = true;
    const owned = () => {
      if (active) {
        active = false;
        liveDialogueQuestions--;
        release();
        this.releases.delete(owned);
      }
    };
    this.releases.delete(release);
    this.releases.add(owned);
    return owned;
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const release of [...this.releases]) release();
    this.releases.clear();
  }
}

export function dialogueResourceSnapshot() {
  return { ...dialogueStreamBudget.snapshot(), liveScopes: liveDialogueScopes, liveQuestions: liveDialogueQuestions };
}

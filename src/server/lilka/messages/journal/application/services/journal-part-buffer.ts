import { isReasoningPartType, narrativePartText } from '@/server/lilka/messages/domain/services/stream-part-coalescence';
import type { ExecutionJournalService, JournalPart } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { boundedJsonByteLength } from '@/server/shared/helpers/bounded-json-byte-length';
import {
  journalStreamBudget,
  reserveStreamBytes,
  StreamCapacityError,
  type StreamResourceBudget,
  waitForStreamOperation,
} from '@/server/shared/helpers/http/stream-resource-budget';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';

type HeldPart = { part: JournalPart; bytes: number; release: () => void };

const PROMPT_FLUSH_PART_TYPES = new Set(['tool-call', 'tool-result', 'tool-error', 'finish-step']);

export const DEFAULT_JOURNAL_PART_MAX_BYTES = 256 * 1024;

/** At most one in-flight batch, one pending batch and one awaited input; no write-closure chain. */
export class JournalPartBuffer {
  private pending: HeldPart[] = [];
  private pendingBytes = 2;
  private inFlightBytes = 0;
  private writing?: Promise<void>;
  private writeError?: unknown;
  private nextPartIndex = 0;
  private nextSourceIndex = 0;
  private textOffset = 0;
  private appending = false;
  private flushTimer?: ReturnType<typeof setTimeout>;
  private cancelled?: unknown;
  private readonly cancellation = new AbortController();
  private readonly externalAbort = () => this.cancel(this.options.signal?.reason ?? new Error('Journal cancelled'));
  constructor(
    private readonly journal: ExecutionJournalService,
    private readonly executionId: string,
    private readonly modelCallId: string,
    private readonly maxParts = 16,
    private readonly maxBytes = DEFAULT_JOURNAL_PART_MAX_BYTES,
    private readonly options: {
      signal?: AbortSignal;
      budget?: StreamResourceBudget;
    } = {},
  ) {
    options.signal?.addEventListener('abort', this.externalAbort, {
      once: true,
    });
    if (options.signal?.aborted) this.externalAbort();
  }

  async append(chunk: MessageStreamChunk): Promise<MessageStreamChunk> {
    this.assertActive();
    if (this.appending) throw new StreamCapacityError('Journal producer must await append before producing another part');
    this.appending = true;
    let held: HeldPart | undefined;
    let coalescedRelease: (() => void) | undefined;
    try {
      if (boundedJsonByteLength(chunk, this.maxBytes) > this.maxBytes)
        throw new StreamCapacityError(`Journal part exceeds ${this.maxBytes}-byte batch limit; no silent truncation`);
      const sourceIndex = this.nextSourceIndex++;
      const record = chunk as unknown as Record<string, unknown>;
      const text = record.text ?? record.textDelta ?? record.delta;
      const narrative = ['text', 'text-delta', 'reasoning', 'reasoning-delta'].includes(chunk.type) && typeof text === 'string';
      const source = {
        streamKey: this.modelCallId,
        sourceStart: sourceIndex,
        sourceEnd: sourceIndex + 1,
        ...(narrative
          ? {
              textStart: this.textOffset,
              textEnd: this.textOffset + text.length,
            }
          : {}),
      };
      if (narrative) this.textOffset += text.length;
      const payload = { ...chunk, journalSource: source };
      const last = this.pending.at(-1);
      let coalesced: JournalPart | null = null;
      if (last && isReasoningPartType(last.part.type) && isReasoningPartType(chunk.type)) {
        const incoming = narrativePartText(payload as MessageStreamChunk),
          previous = narrativePartText(last.part.payload as MessageStreamChunk);
        if (!incoming) coalesced = last.part;
        else {
          const lastSource = (last.part.payload as { journalSource?: Record<string, unknown> }).journalSource;
          const template = {
            ...last.part,
            payload: {
              type: 'reasoning-delta',
              text: '',
              ...(lastSource ? { journalSource: { ...lastSource, sourceEnd: source.sourceEnd, textEnd: source.textEnd } } : {}),
            },
          };
          // JSON encodes adjacent lone surrogates as one astral character after joining.
          const pair =
            previous.length &&
            incoming.length &&
            previous.charCodeAt(previous.length - 1) >= 0xd800 &&
            previous.charCodeAt(previous.length - 1) <= 0xdbff &&
            incoming.charCodeAt(0) >= 0xdc00 &&
            incoming.charCodeAt(0) <= 0xdfff;
          const combinedBytes =
            boundedJsonByteLength(template, this.maxBytes) +
            boundedJsonByteLength(previous, this.maxBytes) +
            boundedJsonByteLength(incoming, this.maxBytes) -
            4 -
            (pair ? 8 : 0);
          if (combinedBytes + 2 <= this.maxBytes && this.pendingBytes - last.bytes + combinedBytes <= this.maxBytes) {
            coalescedRelease = reserveStreamBytes(journalStreamBudget, combinedBytes * 2 + 256, this.options.budget);
            coalesced = { ...template, payload: { ...template.payload, text: `${previous}${incoming}` } };
          }
        }
      }
      const part: JournalPart = coalesced ?? {
        partId: `${this.modelCallId}:${this.nextPartIndex}`,
        partIndex: this.nextPartIndex,
        type: chunk.type,
        occurredAt: 'occurredAt' in chunk && typeof chunk.occurredAt === 'string' ? new Date(chunk.occurredAt) : new Date(),
        payload,
        toolCallId: 'toolCallId' in chunk && typeof chunk.toolCallId === 'string' ? chunk.toolCallId : null,
      };
      const bytes = boundedJsonByteLength(part, Math.max(0, this.maxBytes - 2));
      if (bytes + 2 > this.maxBytes) throw new StreamCapacityError(`Journal part exceeds ${this.maxBytes}-byte batch limit; no silent truncation`);
      held = {
        part,
        bytes,
        release: coalescedRelease ?? reserveStreamBytes(journalStreamBudget, bytes * 2 + 256, this.options.budget),
      };
      coalescedRelease = undefined;
      // Await only at a full bounded batch, never indiscriminately once per token.
      if (!coalesced && (this.pending.length >= this.maxParts || this.pendingBytes + bytes + 1 > this.maxBytes)) {
        await this.makeCapacity();
      }
      this.assertActive();
      if (coalesced && last) {
        this.pending.pop();
        this.pendingBytes -= last.bytes + (this.pending.length ? 1 : 0);
        last.release();
      } else this.nextPartIndex++;
      this.pendingBytes += bytes + (this.pending.length ? 1 : 0);
      this.pending.push(held);
      held = undefined;
      if (PROMPT_FLUSH_PART_TYPES.has(chunk.type) || this.pending.length >= this.maxParts || this.pendingBytes >= this.maxBytes) this.startWrite();
      this.scheduleFlush();
      return payload as MessageStreamChunk;
    } catch (error) {
      if (!this.cancellation.signal.aborted && !this.options.signal?.aborted) this.writeError ??= error;
      this.cancel(error);
      throw error;
    } finally {
      coalescedRelease?.();
      held?.release();
      this.appending = false;
    }
  }

  snapshot() {
    return {
      pendingBytes: this.pending.length ? this.pendingBytes : 0,
      inFlightBytes: this.inFlightBytes,
      pendingParts: this.pending.length,
      inFlightBatches: this.writing ? 1 : 0,
      durability: this.writeError ? 'failed' : this.cancelled ? 'cancelled' : this.pending.length || this.writing ? 'provisional' : 'durable',
    };
  }
  cancel(reason: unknown = new Error('Journal cancelled')): void {
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    this.cancelled ??= reason instanceof Error ? reason : new Error(String(reason ?? 'Journal cancelled'));
    this.cancellation.abort(reason);
    this.options.signal?.removeEventListener('abort', this.externalAbort);
    for (const held of this.pending.splice(0)) held.release();
    this.pendingBytes = 2;
  }
  private assertActive() {
    if (this.writeError) throw this.writeError;
    if (this.cancelled) throw this.cancelled;
    this.options.signal?.throwIfAborted();
  }
  private async makeCapacity() {
    if (this.writing) await waitForStreamOperation(this.writing, this.cancellation.signal);
    this.assertActive();
    this.startWrite();
  }
  private scheduleFlush() {
    if (!this.pending.length || this.cancelled || this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = undefined;
      this.startWrite();
    }, 100);
  }

  private startWrite() {
    if (this.writing || !this.pending.length || this.cancelled) return;
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    const held = this.pending;
    this.pending = [];
    this.inFlightBytes = this.pendingBytes;
    this.pendingBytes = 2;
    this.writing = Promise.resolve()
      .then(() =>
        this.journal.appendPartBatch({
          executionId: this.executionId,
          modelCallId: this.modelCallId,
          parts: held.map((item) => item.part),
        }),
      )
      .then(() => undefined)
      .catch((error) => {
        this.writeError ??= error;
        this.cancel(error);
      })
      .finally(() => {
        for (const item of held) item.release();
        this.inFlightBytes = 0;
        this.writing = undefined;
        this.scheduleFlush();
      });
  }
  /** Stop provisional input, but await the actual SQL owner before reading committed recovery data. */
  async settleFailure(reason: unknown): Promise<void> {
    this.cancel(reason);
    await this.writing;
  }
  async flush(): Promise<void> {
    this.assertActive();
    while (this.writing || this.pending.length) {
      this.startWrite();
      if (this.writing) await waitForStreamOperation(this.writing, this.cancellation.signal);
      this.assertActive();
    }
  }
}

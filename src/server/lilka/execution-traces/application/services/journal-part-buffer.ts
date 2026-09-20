import type { ExecutionJournalService, JournalPart } from '@/server/lilka/execution-traces/application/services/execution-journal.service';
import { coalesceJournalPart } from '@/server/lilka/messages/domain/services/stream-part-coalescence';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';

/** Coalesces stream deltas so persistence cost grows by batches, not tokens. */
export class JournalPartBuffer {
  private readonly pending: JournalPart[] = [];
  private write = Promise.resolve();
  private writeError: unknown;
  private nextPartIndex = 0;
  private pendingBytes = 0;

  constructor(
    private readonly journal: ExecutionJournalService,
    private readonly executionId: string,
    private readonly modelCallId: string,
    private readonly maxParts = 16,
    private readonly maxBytes = 64 * 1024,
  ) {}

  /**
   * Buffers a chunk for durable journaling. This MUST NOT block the caller: the
   * same async generator that appends here also yields the chunk to the live UI
   * (see AssistantStreamCollectorService.forward, which awaits onChunk BEFORE
   * yield). Awaiting SQLite write capacity here previously stalled the generator
   * whenever persistence fell behind, so tokens arrived at the UI in bursts
   * ("text jumping") and the whole turn felt slow. We enqueue flushes and return
   * synchronously; durability and error propagation happen at `flush()`.
   */
  append(chunk: MessageStreamChunk): void {
    const coalesced = coalesceJournalPart(this.pending.at(-1), chunk);
    if (coalesced) {
      const previous = this.pending.pop();
      if (previous) {
        this.pendingBytes -= Buffer.byteLength(JSON.stringify(previous)) + (this.pending.length > 0 ? 1 : 2);
      }
      const boundedPart = this.boundPart(coalesced);
      const partBytes = Buffer.byteLength(JSON.stringify(boundedPart));
      const separatorBytes = this.pending.length > 0 ? 1 : 2;
      if (this.pending.length > 0 && this.pendingBytes + partBytes + separatorBytes > this.maxBytes) this.enqueueFlush();
      this.pending.push(boundedPart);
      this.pendingBytes += partBytes + (this.pending.length === 1 ? 2 : 1);
      if (this.pending.length >= this.maxParts || this.pendingBytes >= this.maxBytes) this.enqueueFlush();
      return;
    }

    const partIndex = this.nextPartIndex++;
    const part: JournalPart = {
      partId: `${this.modelCallId}:${partIndex}`,
      partIndex,
      type: chunk.type,
      occurredAt: 'occurredAt' in chunk && typeof chunk.occurredAt === 'string' ? new Date(chunk.occurredAt) : new Date(),
      payload: chunk,
      toolCallId: 'toolCallId' in chunk && typeof chunk.toolCallId === 'string' ? chunk.toolCallId : null,
    };
    const boundedPart = this.boundPart(part);
    const partBytes = Buffer.byteLength(JSON.stringify(boundedPart));
    // JSON arrays add one byte per comma and two bytes for the brackets.
    const separatorBytes = this.pending.length > 0 ? 1 : 2;
    if (this.pending.length > 0 && this.pendingBytes + partBytes + separatorBytes > this.maxBytes) this.enqueueFlush();
    this.pending.push(boundedPart);
    this.pendingBytes += partBytes + (this.pending.length === 1 ? 2 : 1);
    // Tool boundaries are useful progress evidence even when the model spends
    // minutes thinking before the next delta or the final stream flush.
    if (['tool-call', 'tool-result', 'tool-error'].includes(chunk.type) || this.pending.length >= this.maxParts || this.pendingBytes >= this.maxBytes)
      this.enqueueFlush();
  }

  private boundPart(part: JournalPart): JournalPart {
    if (Buffer.byteLength(JSON.stringify([part])) <= this.maxBytes) return part;
    const originalBytes = Buffer.byteLength(JSON.stringify(part.payload));
    const payloadBase = { type: part.type, truncated: true, originalBytes, preview: '' };
    let low = 0;
    let high = Buffer.byteLength(JSON.stringify(part.payload));
    let best = '';
    const source = JSON.stringify(part.payload);
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const preview = this.utf8Prefix(source, middle);
      const candidate = { ...part, payload: { ...payloadBase, preview } };
      if (Buffer.byteLength(JSON.stringify([candidate])) <= this.maxBytes) {
        best = preview;
        low = middle + 1;
      } else high = middle - 1;
    }
    return { ...part, payload: { ...payloadBase, preview: best } };
  }

  private utf8Prefix(value: string, maxBytes: number): string {
    const bytes = Buffer.from(value, 'utf8');
    if (bytes.byteLength <= maxBytes) return value;
    let end = maxBytes;
    while (end > 0 && (bytes[end] & 0xc0) === 0x80) end -= 1;
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, end));
  }

  async flush(): Promise<void> {
    this.enqueueFlush();
    await this.write;
    if (this.writeError) throw this.writeError;
  }

  private enqueueFlush(): void {
    if (this.pending.length === 0) return;
    const parts = this.pending.splice(0, this.pending.length);
    this.pendingBytes = 0;
    this.write = this.write
      .then(() => this.journal.appendPartBatch({ executionId: this.executionId, modelCallId: this.modelCallId, parts }))
      .then(() => undefined)
      .catch((error) => {
        this.writeError ??= error;
      });
  }
}

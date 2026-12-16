export type AcpDiagnosticSnapshot = {
  text: string;
  retainedBytes: number;
  discardedBytes: number;
  totalBytes: number;
};

/** Raw byte tail: fixed retention even without newlines, and no lifetime log replay. */
export class AcpDiagnosticBuffer {
  private readonly storage: Buffer;
  private size = 0;
  private cursor = 0;
  private totalBytes = 0;
  private loggedThrough = 0;
  constructor(readonly maxBytes = 64 * 1024) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 4 || maxBytes > 16 * 1024 * 1024) throw new Error('ACP_DIAGNOSTIC_BYTE_LIMIT_INVALID');
    this.storage = Buffer.alloc(maxBytes);
  }
  append(chunk: Uint8Array | string): void {
    const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    this.totalBytes += bytes.length;
    if (bytes.length >= this.maxBytes) {
      this.storage.set(bytes.subarray(bytes.length - this.maxBytes));
      this.cursor = 0;
      this.size = this.maxBytes;
      return;
    }
    const first = Math.min(bytes.length, this.maxBytes - this.cursor);
    this.storage.set(bytes.subarray(0, first), this.cursor);
    if (first < bytes.length) this.storage.set(bytes.subarray(first), 0);
    this.cursor = (this.cursor + bytes.length) % this.maxBytes;
    this.size = Math.min(this.maxBytes, this.size + bytes.length);
  }
  private orderedTail(): Buffer {
    if (this.size < this.maxBytes || this.cursor === 0) return this.storage.subarray(0, this.size);
    return Buffer.concat([this.storage.subarray(this.cursor), this.storage.subarray(0, this.cursor)]);
  }
  private completeRange(tail: Buffer, start = 0): { start: number; end: number } {
    let cursor = start;
    while (cursor < tail.length && (tail[cursor] & 0xc0) === 0x80) cursor++;
    let end = tail.length;
    if (end > cursor) {
      let lead = end - 1;
      while (lead > cursor && (tail[lead] & 0xc0) === 0x80) lead--;
      const first = tail[lead];
      const expected = first < 0x80 ? 1 : first >= 0xc2 && first <= 0xdf ? 2 : first >= 0xe0 && first <= 0xef ? 3 : first >= 0xf0 && first <= 0xf4 ? 4 : 1;
      if (end - lead < expected) end = lead;
    }
    return { start: cursor, end };
  }
  snapshot(): AcpDiagnosticSnapshot {
    const tail = this.orderedTail();
    const range = this.completeRange(tail);
    return {
      text: tail.subarray(range.start, range.end).toString('utf8'),
      retainedBytes: tail.length,
      discardedBytes: this.totalBytes - tail.length + range.start,
      totalBytes: this.totalBytes,
    };
  }
  drain(): AcpDiagnosticSnapshot | null {
    const tail = this.orderedTail();
    const base = this.totalBytes - tail.length;
    const range = this.completeRange(tail, Math.max(0, this.loggedThrough - base));
    if (base + range.end <= this.loggedThrough) return null;
    const discardedBytes = Math.max(0, base + range.start - this.loggedThrough);
    const text = tail.subarray(range.start, range.end).toString('utf8');
    this.loggedThrough = base + range.end;
    return { text, retainedBytes: range.end - range.start, discardedBytes, totalBytes: this.totalBytes };
  }
}

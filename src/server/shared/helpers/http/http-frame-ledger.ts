/**  public tRPC output transformer and Fastify write acknowledgement ledger. */
import { reserveStreamBytes } from '@/server/shared/helpers/http/stream-resource-budget';
import { reserveTransportPacket } from './transport-budget-state';
import { jsonEncodingAllowance, payloadOwnedBy, TransportOwner, transportOwner, transportStage } from './transport-owner';

type Lease = { release: () => void };
const states = new WeakMap<TransportOwner, HttpFrameLedger>();
export function frameLedger(owner: TransportOwner): HttpFrameLedger {
  let state = states.get(owner);
  if (!state) {
    state = new HttpFrameLedger(owner);
    states.set(owner, state);
  }
  return state;
}

export class HttpFrameLedger {
  kind: 'json' | 'jsonl' | 'sse' = 'json';
  boundedPayload = false;
  private readonly captured = new WeakSet<object>();
  private readonly pendingSources: Lease[] = [];
  private readonly frames: Lease[] = [];
  private linePrefix = '';
  private lineLength = 0;
  private event = '';
  private frameHasLines = false;
  constructor(readonly owner: TransportOwner) {}

  captureResult(value: unknown): void {
    this.owner.assertOpen();
    const owned = value !== null && typeof value === 'object' && payloadOwnedBy(value, this.owner);
    if (owned) this.boundedPayload = true;
    if (!this.boundedPayload && this.kind === 'json') return;
    if (value !== null && typeof value === 'object') {
      if (this.captured.has(value)) return;
      this.captured.add(value);
      // readReplayPage transferred its existing source-page reservation.
      if (payloadOwnedBy(value, this.owner)) return;
    }
    // Before a result can be held in rpcCalls awaiting another batched RPC.
    (() => {
      const bytes = jsonEncodingAllowance(value);
      return this.owner.register(reserveStreamBytes(transportStage, bytes), bytes);
    })();
  }

  captureStreamValue(value: unknown): void {
    this.owner.assertOpen();
    // Includes a conservative source-retention allowance before forwarding a
    // yielded value to tRPC; independent of generator's own existing reader lease.
    const release = (() => {
      const bytes = jsonEncodingAllowance(value);
      return this.owner.register(reserveStreamBytes(transportStage, bytes), bytes);
    })();
    this.pendingSources.push({ release });
  }

  /** Called BEFORE existing output transformer allocates/serializes a value.
   * Existing Lilka transformer is absent => identity, inspected in actual module.
   */
  beginEncoding(value: unknown): { commit: () => void; rollback: () => void } {
    this.owner.assertOpen();
    if (!this.boundedPayload && this.kind === 'json') return { commit() {}, rollback() {} };
    const source = this.kind === 'sse' ? this.pendingSources.shift() : undefined;
    const bytes = jsonEncodingAllowance(value, 16 * 1024 * 1024, this.kind === 'json' ? 1 : 2);
    const encoding = this.owner.register(reserveStreamBytes(transportStage, bytes), bytes);
    let done = false;
    const release = () => {
      encoding();
      source?.release();
    };
    return {
      commit: () => {
        if (done) return;
        done = true;
        if (this.kind === 'json') return; // whole-response ownership until terminal+work0
        const releaseCount = reserveTransportPacket();
        const releaseFrame = this.owner.register(() => {
          releaseCount();
          release();
        });
        this.frames.push({ release: releaseFrame });
      },
      rollback: () => {
        if (done) return;
        done = true;
        release();
      },
    };
  }

  /** Inspect framing bytes WITHOUT decoding/copying response payload.
   * Returned leases belong to this actual write callback, not merely write().
   */
  acceptWrite(chunk: Uint8Array | string): Lease[] {
    if (this.kind === 'json') return [];
    const completed: Lease[] = [];
    const length = typeof chunk === 'string' ? chunk.length : chunk.byteLength;
    for (let index = 0; index < length; index++) {
      const byte = typeof chunk === 'string' ? chunk.charCodeAt(index) : chunk[index]!;
      if (this.kind === 'jsonl') {
        if (byte === 10) {
          const frame = this.frames.shift();
          if (!frame) throw new Error('UNOWNED_JSONL_FRAME');
          completed.push(frame);
        }
        continue;
      }
      if (byte !== 10) {
        if (this.lineLength < 64) this.linePrefix += String.fromCharCode(byte);
        this.lineLength++;

        continue;
      }
      if (this.lineLength > 0 && this.linePrefix.startsWith('event: ')) {
        if (this.lineLength > 64) throw new Error('SSE_CONTROL_OVERSIZE');
        this.event = this.linePrefix.slice(7).trim();
      }
      if (this.lineLength === 0 && this.frameHasLines) {
        // Installed adapter's fixed connected/ping/return frames bypass output
        // transformer and fit the request's fixed metadata reservation.
        if (!['connected', 'ping', 'return'].includes(this.event)) {
          const frame = this.frames.shift();
          if (!frame) throw new Error('UNOWNED_SSE_FRAME');
          completed.push(frame);
        }
        this.event = '';
        this.frameHasLines = false;
      } else if (this.lineLength > 0) {
        this.frameHasLines = true;
      }
      this.linePrefix = '';
      this.lineLength = 0;
    }
    return completed;
  }

  async *wrap<T>(source: AsyncIterable<T>): AsyncIterable<T> {
    const iterator = source[Symbol.asyncIterator]();
    try {
      for (;;) {
        const done = this.owner.holdWork('iterator-next');
        let result: IteratorResult<T>;
        try {
          result = await iterator.next();
        } finally {
          done();
        }
        this.owner.assertOpen();
        if (result.done) return;
        this.captureStreamValue(result.value);
        yield result.value;
      }
    } finally {
      const done = this.owner.holdWork('iterator-return');
      try {
        await iterator.return?.();
      } finally {
        done();
      }
    }
  }
}

/** Preserve the existing transformer contract. No SuperJSON is currently configured.
 * Custom codecs that expand arbitrarily require an explicit bounded preflight;
 * do not claim a universal bound for an arbitrary user-supplied transformer.
 */
type Transformer = { serialize(value: unknown): unknown; deserialize(value: unknown): unknown };
export function wrapTransportTransformer(existing?: Transformer | { input: Transformer; output: Transformer }) {
  const identity = { serialize: (value: unknown) => value, deserialize: (value: unknown) => value };
  const transformer = !existing ? { input: identity, output: identity } : 'input' in existing ? existing : { input: existing, output: existing };
  return {
    input: transformer.input,
    output: {
      deserialize: (value: unknown) => transformer.output.deserialize(value),
      serialize(value: unknown) {
        const owner = transportOwner();
        if (!owner || owner.mode !== 'http') return transformer.output.serialize(value);
        const lease = frameLedger(owner).beginEncoding(value);
        try {
          const transformed = transformer.output.serialize(value);
          lease.commit();
          return transformed;
        } catch (error) {
          lease.rollback();
          throw error;
        }
      },
    },
  };
}

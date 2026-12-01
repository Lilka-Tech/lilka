/** Bounded ownership of data retained by real transport operations. */

import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { desktopStreamBudget, reserveStreamBytes, transportStreamBudget } from '@/server/shared/helpers/http/stream-resource-budget';

import { reserveTransportOwner, transportOwnerUsage } from './transport-budget-state';
export const transportStage = transportStreamBudget;
const current = new AsyncLocalStorage<TransportOwner>();
export class TransportCapacityError extends Error {
  readonly code = 'LOCAL_RESOURCE_CAPACITY_EXCEEDED';
}

/** Upper bound without constructing JSON or enumerating unbounded key arrays.
 * Only plain JSON DTOs: other types fail explicitly, rather than invoking getters/toJSON.
 * Page payloads are parsed JSON and bounded metadata. Do not apply to arbitrary RPCs.
 */
export function jsonEncodingAllowance(value: unknown, maxBytes = 16 * 1024 * 1024, formatCopies = 1): number {
  type Cursor = { depth: number; release: () => void } & (
    | { kind: 'array'; value: unknown[]; index: number }
    | { kind: 'object'; iterator: Generator<[string, PropertyDescriptor]> }
  );
  // A DFS cursor retains siblings in their original object, never in a copied
  // Object.keys/entries array. Scratch grows128B per actual nesting level.
  const releaseCurrent = reserveStreamBytes(transportStage, 128);
  const cursors: Cursor[] = [];
  let bytes = 1024,
    nodes = 0,
    currentValue = value,
    depth = 0,
    hasCurrent = true;
  const charge = (size: number) => {
    bytes += size;
    if (!Number.isSafeInteger(bytes) || bytes > maxBytes) throw new TransportCapacityError('Transport encoding capacity exceeded');
  };
  function* entries(object: object): Generator<[string, PropertyDescriptor]> {
    for (const key in object) {
      if (!Object.hasOwn(object, key)) continue;
      yield [key, Object.getOwnPropertyDescriptor(object, key)!];
    }
  }
  try {
    for (;;) {
      if (hasCurrent) {
        if (++nodes > 262144 || depth > 64) throw new TransportCapacityError('Transport encoding shape exceeded');
        const item = currentValue;
        hasCurrent = false;
        if (typeof item === 'string') charge(stringEncodingBytes(item, formatCopies));
        else if (
          item === null ||
          typeof item === 'boolean' ||
          typeof item === 'number' ||
          item === undefined ||
          typeof item === 'function' ||
          typeof item === 'symbol'
        )
          charge(128);
        else if (typeof item !== 'object') throw new TransportCapacityError('Non-JSON transport value');
        else if (item instanceof Date) {
          if (Object.hasOwn(item, 'toJSON')) throw new TransportCapacityError('Custom Date codec requires a bounded contract');
          charge(256);
        } else if (Buffer.isBuffer(item)) {
          if (Object.hasOwn(item, 'toJSON')) throw new TransportCapacityError('Custom Buffer codec requires a bounded contract');
          charge(item.length * 64 + 256);
        } else {
          // Ordinary class entities/Map/Set keep existing JSON.stringify own-
          // enumerable-property semantics. Never invoke a custom expansion codec.
          let prototype: object | null = item;
          for (let level = 0; prototype && level < 32; level++, prototype = Object.getPrototypeOf(prototype)) {
            const codec = Object.getOwnPropertyDescriptor(prototype, 'toJSON');
            if (codec && (!('value' in codec) || typeof codec.value === 'function'))
              throw new TransportCapacityError('Custom transport codec requires a bounded contract');
          }
          charge(16);
          const release = reserveStreamBytes(transportStage, 128);
          if (Array.isArray(item)) {
            // Sparse arrays encode every hole as null; do not scan only own keys.
            if (item.length * 2 > maxBytes) {
              release();
              throw new TransportCapacityError('Transport sparse array exceeds capacity');
            }
            cursors.push({ kind: 'array', value: item, index: 0, depth, release });
          } else cursors.push({ kind: 'object', iterator: entries(item), depth, release });
        }
      }
      let advanced = false;
      while (cursors.length) {
        const cursor = cursors.at(-1)!;
        if (cursor.kind === 'array') {
          if (cursor.index >= cursor.value.length) {
            cursors.pop();
            cursor.release();
            continue;
          }
          const descriptor = Object.getOwnPropertyDescriptor(cursor.value, String(cursor.index++));
          if (descriptor && !('value' in descriptor)) throw new TransportCapacityError('Accessor transport value');
          currentValue = descriptor && 'value' in descriptor ? descriptor.value : null;
          depth = cursor.depth + 1;
          advanced = true;
          break;
        }
        const next = cursor.iterator.next();
        if (next.done) {
          cursors.pop();
          cursor.release();
          continue;
        }
        const [key, descriptor] = next.value;
        if (!('value' in descriptor)) throw new TransportCapacityError('Accessor transport value');
        // JSON.stringify omits these properties; arrays above encode them as null.
        if (descriptor.value === undefined || typeof descriptor.value === 'function' || typeof descriptor.value === 'symbol') continue;
        charge(stringEncodingBytes(key, formatCopies) + 32);
        currentValue = descriptor.value;
        depth = cursor.depth + 1;
        advanced = true;
        break;
      }
      if (!advanced) break;
      hasCurrent = true;
    }
    return bytes;
  } finally {
    for (const cursor of cursors) cursor.release();
    releaseCurrent();
  }
}

function stringEncodingBytes(value: string, formatCopies = 1): number {
  let units = 2,
    utf8 = 2; // JSON quotes
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c === 34 || c === 92 || c === 8 || c === 9 || c === 10 || c === 12 || c === 13) {
      units += 2;
      utf8 += 2;
    } else if (c < 32) {
      units += 6;
      utf8 += 6;
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < value.length && value.charCodeAt(i + 1) >= 0xdc00 && value.charCodeAt(i + 1) <= 0xdfff) {
      units += 2;
      utf8 += 4;
      i++;
    } else if (c >= 0xd800 && c <= 0xdfff) {
      units += 6;
      utf8 += 6;
    } else {
      units++;
      utf8 += c < 128 ? 1 : c < 2048 ? 2 : 3;
    }
  }
  return units * 2 * formatCopies + utf8;
}

export class TransportOwner {
  private readonly releases = new Set<() => void>();
  private handlerDone = false;
  readonly ownerId: string;
  readonly settled: Promise<void>;
  private resolveSettled!: () => void;
  private transportBytes = 4096;
  private readonly cleanups = new Set<() => void>();
  private procedures = 0;
  private readonly work = new Map<string, number>([['handler', 1]]);
  private active = 1; // actual adapter handler, not just procedures
  private terminal = false;
  private released = false;
  private closeRequested = false;
  private observerAllowed = true;
  private readonly base: () => void;
  private readonly releaseOwnerCount: () => void;
  constructor(
    readonly mode: 'http' | 'ws' = 'http',
    private readonly onRelease?: () => void,
  ) {
    const count = reserveTransportOwner();
    this.releaseOwnerCount = count.release;
    try {
      this.base = reserveStreamBytes(transportStage, 4096);
    } catch (error) {
      this.releaseOwnerCount();
      throw error;
    }
    this.ownerId = randomUUID();
    count.bind(this.ownerId);
    this.settled = new Promise<void>((resolve) => {
      this.resolveSettled = resolve;
    });
  }
  get closed() {
    return this.terminal || this.closeRequested;
  }
  requestClose() {
    this.closeRequested = true;
  }
  get hasPayload() {
    return this.releases.size !== 0;
  }
  assertOpen() {
    if (this.closed) throw new Error('TRANSPORT_CLOSED');
  }
  run<T>(work: () => T): T {
    return current.run(this, work);
  }
  async operation<T>(work: () => Promise<T>): Promise<T> {
    this.assertOpen();
    if (this.procedures >= 1024) throw new TransportCapacityError('Transport concurrent procedure capacity exceeded');
    const releaseMetadata = this.register(reserveStreamBytes(transportStage, 256), 256);
    const done = this.holdWork('procedure');
    this.procedures++;
    try {
      return await this.run(work);
    } finally {
      this.procedures--;
      releaseMetadata();
      done();
    }
  }
  /** Transfer the existing page lease without release/reacquire; encoding has its own pre-copy boundary. */
  accept(value: unknown, pageRelease: () => void): void {
    this.assertOpen();
    // Source lease transferred before returning the DTO. HTTP encoding is
    // owned at public output-transformer boundary, including JSONL/SSE framing.
    this.register(pageRelease);
    if (value !== null && typeof value === 'object') associatePayload(value, this);
  }
  addCleanup(cleanup: () => void) {
    this.cleanups.add(cleanup);
  }
  register(release: () => void, transportBytes = 0): () => void {
    this.transportBytes += transportBytes;
    let held = true;
    const finish = () => {
      if (!held) return;
      held = false;
      this.releases.delete(finish);
      this.transportBytes -= transportBytes;
      release();
    };
    this.releases.add(finish);
    return finish;
  }
  disallowObserver() {
    this.observerAllowed = false;
  }
  observerSnapshot() {
    if (!this.observerAllowed) return null;
    return { ownerId: this.ownerId, reservedBytesAtSnapshot: this.transportBytes, stage: 'transport' as const };
  }
  holdWork(
    label: 'procedure' | 'body-read' | 'body-cancel' | 'body-lifetime' | 'socket-write' | 'iterator-next' | 'iterator-return' | 'work' = 'work',
  ): () => void {
    this.active++;
    this.work.set(label, (this.work.get(label) ?? 0) + 1);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.active--;
      const remaining = (this.work.get(label) ?? 1) - 1;
      if (remaining) this.work.set(label, remaining);
      else this.work.delete(label);
      this.reclaim();
    };
  }

  transportEnded() {
    this.terminal = true;
    this.reclaim();
  }
  handlerSettled() {
    if (this.handlerDone) return;
    this.handlerDone = true;
    this.active--;
    this.work.delete('handler');
    this.reclaim();
  }
  private reclaim() {
    if (!this.terminal || this.active !== 0 || this.released) return;
    this.released = true;
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.clear();
    for (const release of [...this.releases]) release();
    this.base();
    this.transportBytes -= 4096;
    this.releaseOwnerCount();
    this.onRelease?.();
    this.resolveSettled();
  }
}
export function transportOwner(): TransportOwner | undefined {
  return current.getStore();
}
export function transportSnapshot() {
  return { ...transportStage.snapshot(), ...transportOwnerUsage(), aggregate: desktopStreamBudget.snapshot() };
}

// FIFO associations preserve independently charged concurrent requests even
// when the same cached object is returned twice. Cleanup avoids cached roots
// accumulating dead owner descriptors forever.
const payloadOwners = new WeakMap<object, TransportOwner[]>();
export function associatePayload(value: object, owner: TransportOwner): void {
  const list = payloadOwners.get(value) ?? [];
  if (list.includes(owner)) return;
  list.push(owner);
  payloadOwners.set(value, list);
  owner.addCleanup(() => {
    const at = list.indexOf(owner);
    if (at >= 0) list.splice(at, 1);
    if (!list.length && payloadOwners.get(value) === list) payloadOwners.delete(value);
  });
}
export function ownerOfPayload(value: object): TransportOwner | undefined {
  return payloadOwners.get(value)?.[0];
}
export function payloadOwnedBy(value: object, owner: TransportOwner): boolean {
  return payloadOwners.get(value)?.includes(owner) ?? false;
}
export function takePayloadOwner(value: object): TransportOwner | undefined {
  const list = payloadOwners.get(value);
  const owner = list?.shift();
  if (list && !list.length) payloadOwners.delete(value);
  return owner;
}

export function currentTransportObserver() {
  return transportOwner()?.observerSnapshot() ?? null;
}

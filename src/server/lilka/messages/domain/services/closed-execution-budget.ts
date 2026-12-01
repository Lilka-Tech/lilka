import { createHash } from 'node:crypto';
import { desktopStreamBudget } from '@/server/shared/helpers/http/stream-resource-budget';

export const CLOSED_EXECUTION_LIMITS = Object.freeze({
  steps: 256,
  effects: 256,
  noProgress: 256,
  invocations: 16,
  traceEntries: 4096,
  stateBytes: 1024 * 1024,
});
export class ClosedExecutionCapacityError extends Error {
  readonly code = 'CLOSED_EXECUTION_CAPACITY_EXCEEDED';
  constructor() {
    super('CLOSED_EXECUTION_CAPACITY_EXCEEDED');
  }
}
/** Bounded traversal before cloning or retaining. Shared object references count once. */
export function closedStateBytes(value: unknown): number {
  const seen = new Set<object>();
  let bytes = 0,
    nodes = 0;
  const add = (amount: number) => {
    bytes += amount;
    if (bytes > CLOSED_EXECUTION_LIMITS.stateBytes) throw new ClosedExecutionCapacityError();
  };
  const visit = (item: unknown, depth: number) => {
    if (++nodes > 65536 || depth > 64) throw new ClosedExecutionCapacityError();
    if (typeof item === 'string') {
      add(Buffer.byteLength(item) + 16);
      return;
    }
    if (!item || typeof item !== 'object') {
      add(16);
      return;
    }
    if (seen.has(item)) return;
    seen.add(item);
    add(64);
    for (const key in item)
      if (Object.hasOwn(item, key)) {
        add(Buffer.byteLength(key) + 16);
        visit((item as Record<string, unknown>)[key], depth + 1);
      }
  };
  visit(value, 0);
  return bytes;
}
export function closedDiagnosticMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const bytes = Buffer.byteLength(message);
  if (bytes <= 4096) return message;
  return `CLOSED_DIAGNOSTIC_OVERSIZE originalBytes=${bytes} sha256=${createHash('sha256').update(message).digest('hex')} contentOmitted=true`;
}
export class ClosedExecutionBudget {
  private bytes = 0;
  private charged = 0;
  private releases: Array<() => void> = [];
  retain(value: unknown) {
    const bytes = closedStateBytes(value);
    if (this.bytes + bytes > CLOSED_EXECUTION_LIMITS.stateBytes - 16 * 1024) throw new ClosedExecutionCapacityError();
    let release: () => void;
    try {
      release = desktopStreamBudget.reserve(bytes * 4 + 256);
    } catch {
      throw new ClosedExecutionCapacityError();
    }
    this.releases.push(release);
    this.bytes += bytes;
    this.charged += bytes * 4 + 256;
  }
  array<T>(initial: readonly T[], maxEntries: number): T[] {
    if (!Array.isArray(initial) || initial.length > maxEntries) throw new ClosedExecutionCapacityError();
    this.retain(initial);
    const array: T[] = structuredClone(initial);
    Object.defineProperty(array, 'push', {
      value: (...items: T[]) => {
        if (array.length + items.length > maxEntries) throw new ClosedExecutionCapacityError();
        this.retain(items);
        return Array.prototype.push.apply(array, items);
      },
    });
    return array;
  }
  transfer(owner: object) {
    const previous = retained.get(owner) ?? { bytes: 0, releases: [] };
    previous.bytes += this.charged;
    previous.releases.push(...this.releases);
    retained.set(owner, previous);
    this.releases = [];
    this.bytes = 0;
    this.charged = 0;
  }
  close() {
    for (const release of this.releases.splice(0)) release();
    this.bytes = 0;
    this.charged = 0;
  }
}
const retained = new WeakMap<object, { bytes: number; releases: Array<() => void> }>();
/** One owner covers shared trace/checkpoint references; distinct copies are charged separately. */
export function retainClosedRunState(owner: object, values: unknown[]) {
  const bytes = closedStateBytes(values) * 4 + 256;
  let held = retained.get(owner);
  if (!held) {
    held = { bytes: 0, releases: [] };
    retained.set(owner, held);
  }
  if (bytes > held.bytes) {
    held.releases.push(desktopStreamBudget.reserve(bytes - held.bytes));
    held.bytes = bytes;
  }
  // A decreasing state keeps its existing conservative reservation until owner release.
}
export function releaseClosedRunState(owner: object) {
  const held = retained.get(owner);
  if (!held) return;
  retained.delete(owner);
  for (const release of held.releases) release();
}

/** Reclaim obsolete resume copies only after canonical state and its live references were replaced. */
export function compactClosedRunState(owner: object, values: unknown[]) {
  const bytes = closedStateBytes(values) * 4 + 256;
  const held = retained.get(owner);
  if (!held) {
    retainClosedRunState(owner, values);
    return;
  }
  if (bytes > held.bytes) held.releases.push(desktopStreamBudget.reserve(bytes - held.bytes));
  for (const release of held.releases) release();
  retained.set(owner, { bytes, releases: [desktopStreamBudget.reserve(bytes)] });
}

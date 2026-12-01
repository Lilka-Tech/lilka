import { boundedJsonByteLength } from '@/server/shared/helpers/bounded-json-byte-length';
import { conversationLiveBudget, reserveStreamBytes, StreamCapacityError } from '@/server/shared/helpers/http/stream-resource-budget';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';

type Entry = { bytes: number; release: () => void; token: number };
type Window = {
  events: MessageStreamChunk[];
  entries: Entry[];
  base: number;
  next: number;
  bytes: number;
};
/** Global eviction retains only replay hints; durable journal remains the replay authority. */
export class ConversationLiveWindow {
  private windows = new Map<string, Window>();
  private order = new Map<number, string>();
  private nextToken = 0;
  private readonly budget = conversationLiveBudget;
  constructor(
    readonly maxBytes = 256 * 1024,
    readonly maxEvents = 512,
  ) {}
  private window(id: string, events: MessageStreamChunk[]) {
    let state = this.windows.get(id);
    if (!state) {
      state = { events, entries: [], base: 0, next: 0, bytes: 0 };
      this.windows.set(id, state);
    }
    return state;
  }
  private evict(state: Window) {
    const held = state.entries.shift();
    if (!held) return;
    state.events.shift();
    state.base++;
    state.bytes -= held.bytes;
    this.order.delete(held.token);
    held.release();
  }
  push(id: string, events: MessageStreamChunk[], chunk: MessageStreamChunk) {
    const state = this.window(id, events),
      bytes = boundedJsonByteLength(chunk, Math.max(0, Math.floor((this.maxBytes - 256) / 2))) * 2 + 256;
    if (bytes > this.maxBytes) throw new StreamCapacityError('Conversation live event exceeds bounded window; durable detail required');
    while (state.entries.length && (state.entries.length >= this.maxEvents || state.bytes + bytes > this.maxBytes)) this.evict(state);
    while (this.budget.snapshot().usedBytes + bytes > this.budget.maxBytes) {
      const oldest = this.order.values().next().value;
      if (oldest === undefined) break;
      this.evict(this.windows.get(oldest)!);
    }
    const release = reserveStreamBytes(this.budget, bytes),
      token = this.nextToken++,
      index = state.next++;
    state.entries.push({ bytes, release, token });
    state.events.push(chunk);
    state.bytes += bytes;
    this.order.set(token, id);
    return index;
  }
  boundary(id: string, events: MessageStreamChunk[]) {
    const state = this.window(id, events);
    return {
      baseEventIndex: state.base,
      nextEventIndex: state.next,
      bytes: state.bytes,
      events: state.entries.length,
    };
  }
  read(id: string, index: number) {
    const state = this.windows.get(id);
    return state?.events[index - state.base];
  }
  release(id: string) {
    const state = this.windows.get(id);
    if (!state) return;
    while (state.entries.length) this.evict(state);
    this.windows.delete(id);
  }
  clear() {
    for (const id of [...this.windows.keys()]) this.release(id);
  }
  snapshot() {
    return this.budget.snapshot();
  }
}

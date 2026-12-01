export const UI_CONVERSATION_BYTES = 8 * 1024 * 1024;
export const UI_GLOBAL_BYTES = 32 * 1024 * 1024;
type Entry = { conversationId: string; reservedBytes: number };
export class ResidentPayloadBudget {
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private revision = 0;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.revision;
  has(owner: string, conversationId?: string): boolean {
    return this.entries.has(owner) && (!conversationId || this.entries.get(owner)?.conversationId === conversationId);
  }
  acquire(owner: string, conversationId: string, reservedBytes: number): boolean {
    const existing = this.entries.get(owner);
    if (existing?.conversationId === conversationId && existing.reservedBytes === reservedBytes) return true;
    let global = 0,
      scoped = 0;
    for (const [key, entry] of this.entries) {
      if (key === owner) continue;
      global += entry.reservedBytes;
      if (entry.conversationId === conversationId) scoped += entry.reservedBytes;
    }
    if (global + reservedBytes > UI_GLOBAL_BYTES || scoped + reservedBytes > UI_CONVERSATION_BYTES) return false;
    this.entries.set(owner, { conversationId, reservedBytes });
    this.changed();
    return true;
  }
  release(owner: string): void {
    if (this.entries.delete(owner)) this.changed();
  }
  inspect() {
    return {
      owners: this.entries.size,
      reservedBytes: [...this.entries.values()].reduce((sum, entry) => sum + entry.reservedBytes, 0),
      byConversation: [...this.entries.values()].reduce<Record<string, number>>((result, entry) => {
        result[entry.conversationId] = (result[entry.conversationId] ?? 0) + entry.reservedBytes;
        return result;
      }, {}),
    };
  }
  private changed() {
    this.revision++;
    for (const listener of this.listeners) listener();
  }
}
export const residentPayloadBudget = new ResidentPayloadBudget();

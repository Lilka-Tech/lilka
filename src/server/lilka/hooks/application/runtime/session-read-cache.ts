import { Injectable } from '@nestjs/common';

/**
 * Tracks which DotAgents files were already injected in a session. A context
 * compaction invalidates the entry so axioms are re-injected before the next
 * write, as required by the memory hooks contract.
 */
@Injectable()
export class SessionReadCache {
  private readonly reads = new Map<string, Set<string>>();

  private session(sessionKey: string): Set<string> {
    let entry = this.reads.get(sessionKey);
    if (!entry) {
      entry = new Set();
      this.reads.set(sessionKey, entry);
    }
    return entry;
  }

  has(sessionKey: string, path: string): boolean {
    return this.reads.get(sessionKey)?.has(path) ?? false;
  }

  mark(sessionKey: string, path: string): void {
    this.session(sessionKey).add(path);
  }

  clear(sessionKey: string): void {
    this.reads.delete(sessionKey);
  }

  clearAll(): void {
    this.reads.clear();
  }

  size(sessionKey: string): number {
    return this.reads.get(sessionKey)?.size ?? 0;
  }
}

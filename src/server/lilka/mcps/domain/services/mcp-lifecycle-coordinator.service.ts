import { Injectable } from '@nestjs/common';

/** Serializes storage/runtime transitions while connection handshakes stay cancellable. */
@Injectable()
export class McpLifecycleCoordinator {
  private readonly tails = new Map<string, Promise<void>>();
  private readonly attempts = new Map<string, symbol>();

  async run<T>(id: string, work: () => Promise<T>): Promise<T> {
    const result = (this.tails.get(id) ?? Promise.resolve()).then(work);
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    this.tails.set(id, tail);
    try {
      return await result;
    } finally {
      if (this.tails.get(id) === tail) this.tails.delete(id);
    }
  }

  beginConnection(id: string): symbol {
    const attempt = Symbol(id);
    this.attempts.set(id, attempt);
    return attempt;
  }

  isCurrentConnection(id: string, attempt: symbol): boolean {
    return this.attempts.get(id) === attempt;
  }

  invalidateConnection(id: string): void {
    this.attempts.delete(id);
  }

  finishConnection(id: string, attempt: symbol): void {
    if (this.isCurrentConnection(id, attempt)) this.attempts.delete(id);
  }
}

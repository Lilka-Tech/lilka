import { AsyncLocalStorage } from 'node:async_hooks';

const system2Forbidden = new AsyncLocalStorage<boolean>();
const closedRuns = new Map<string, number>();

export class System1OnlyUnsupportedError extends Error {
  readonly code = 'SYSTEM_1_ONLY_UNSUPPORTED';

  constructor(readonly reason: string) {
    super(`SYSTEM_1_ONLY_UNSUPPORTED: ${reason}`);
    this.name = 'System1OnlyUnsupportedError';
  }
}

export function isSystem2Forbidden(): boolean {
  return system2Forbidden.getStore() === true;
}

export function isSystem2ForbiddenForRun(runId: string): boolean {
  return closedRuns.has(runId);
}

export function assertSystem2Allowed(operation = 'generative_execution'): void {
  if (isSystem2Forbidden()) throw new System1OnlyUnsupportedError(operation);
}

/** A child operation can inherit or strengthen this restriction, never relax it. */
export function withoutSystem2<T>(operation: () => T): T {
  return system2Forbidden.run(true, operation);
}

/** Generator bodies execute at next/return/throw time, outside their creation scope. */
export function bindWithoutSystem2<Y, R>(stream: AsyncGenerator<Y, R, unknown>, runId?: string): AsyncGenerator<Y, R, unknown> {
  let started = false;
  let released = false;
  const release = () => {
    if (!runId || released) return;
    released = true;
    const count = closedRuns.get(runId) ?? 0;
    if (count <= 1) closedRuns.delete(runId);
    else closedRuns.set(runId, count - 1);
  };
  const step = async (operation: () => Promise<IteratorResult<Y, R>>): Promise<IteratorResult<Y, R>> => {
    if (!started) {
      started = true;
      if (runId) closedRuns.set(runId, (closedRuns.get(runId) ?? 0) + 1);
    }
    try {
      const result = await withoutSystem2(operation);
      if (result.done) release();
      return result;
    } catch (error) {
      release();
      throw error;
    }
  };
  return {
    next: (...args) => step(() => stream.next(...args)),
    return: (value) => step(() => stream.return(value)),
    throw: (error) => step(() => stream.throw(error)),
    async [Symbol.asyncDispose]() {
      await step(() => stream.return(undefined as R));
    },
    [Symbol.asyncIterator]() {
      return this;
    },
  };
}

/** Only the validated advisor grant boundary may open a child generative scope. Parent restrictions resume afterwards. */
export function withAuthorizedAgentGeneration<T>(operation: () => T): T {
  return system2Forbidden.run(false, operation);
}

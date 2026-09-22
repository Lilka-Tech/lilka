import { AsyncLocalStorage } from 'node:async_hooks';

const generationBlocked = new AsyncLocalStorage<boolean>();
const blockedRuns = new Map<string, number>();

export class GenerationUnsupportedError extends Error {
  readonly code = 'GENERATION_UNSUPPORTED';

  constructor(readonly reason: string) {
    super(`GENERATION_UNSUPPORTED: ${reason}`);
    this.name = 'GenerationUnsupportedError';
  }
}

export function isGenerationBlocked(): boolean {
  return generationBlocked.getStore() === true;
}

export function isGenerationBlockedForRun(runId: string): boolean {
  return blockedRuns.has(runId);
}

export function assertGenerationAllowed(operation = 'generative_execution'): void {
  if (isGenerationBlocked()) throw new GenerationUnsupportedError(operation);
}

/** A child operation can inherit or strengthen this restriction, never relax it. */
export function withoutGeneration<T>(operation: () => T): T {
  return generationBlocked.run(true, operation);
}

/** Generator bodies execute at next/return/throw time, outside their creation scope. */
export function bindWithoutGeneration<Y, R>(stream: AsyncGenerator<Y, R, unknown>, runId?: string): AsyncGenerator<Y, R, unknown> {
  let started = false;
  let released = false;
  const release = () => {
    if (!runId || released) return;
    released = true;
    const count = blockedRuns.get(runId) ?? 0;
    if (count <= 1) blockedRuns.delete(runId);
    else blockedRuns.set(runId, count - 1);
  };
  const step = async (operation: () => Promise<IteratorResult<Y, R>>): Promise<IteratorResult<Y, R>> => {
    if (!started) {
      started = true;
      if (runId) blockedRuns.set(runId, (blockedRuns.get(runId) ?? 0) + 1);
    }
    try {
      const result = await withoutGeneration(operation);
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
  return generationBlocked.run(false, operation);
}

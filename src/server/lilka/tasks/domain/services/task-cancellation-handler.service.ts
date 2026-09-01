import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import { TaskCancelledError } from '../errors/task-cancelled.error';
import { TaskAbortRegistryService } from '../services/task-abort-registry.service';

@Injectable()
export class TaskCancellationHandler {
  constructor(
    @InjectPinoLogger(TaskCancellationHandler.name)
    private readonly logger: PinoLogger,
    private readonly abortRegistry: TaskAbortRegistryService,
  ) {}

  throwIfCancelled(taskId: string, abortSignal: AbortSignal): void {
    if (abortSignal.aborted) {
      const failureReason = this.abortRegistry.getFailureReason(taskId);
      if (failureReason) throw new Error(failureReason);
      if (this.isTaskTimedOut(taskId) || this.isTimeoutAbort(abortSignal.reason)) {
        throw new Error('Task execution timed out');
      }
      throw new TaskCancelledError();
    }
  }

  async nextWithAbort(
    iterator: AsyncIterator<DomainStreamChunk, string, unknown>,
    taskId: string,
    abortSignal: AbortSignal,
  ): Promise<IteratorResult<DomainStreamChunk, string>> {
    return Promise.race([iterator.next(), this.rejectOnAbort(taskId, abortSignal)]) as Promise<IteratorResult<DomainStreamChunk, string>>;
  }

  async promiseWithAbort<T>(promise: Promise<T>, taskId: string, abortSignal: AbortSignal): Promise<T> {
    return Promise.race([promise, this.rejectOnAbort(taskId, abortSignal)]) as Promise<T>;
  }

  async returnWithAbort(iterator: AsyncIterator<DomainStreamChunk, string, unknown>, taskId: string, value: string, _abortSignal: AbortSignal): Promise<void> {
    if (!iterator.return) return;
    try {
      let timeoutId: number | NodeJS.Timeout | null = null;
      try {
        await Promise.race([
          iterator.return(value),
          new Promise<undefined>((resolve) => {
            timeoutId = setTimeout(resolve, 1_000);
          }),
        ]);
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    } catch (error) {
      this.logger.warn(`Error during iterator cleanup for task ${taskId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private rejectOnAbort(taskId: string, abortSignal: AbortSignal): Promise<never> {
    if (abortSignal.aborted) return Promise.reject(this.toAbortError(taskId, abortSignal));
    return new Promise((_, reject) => {
      abortSignal.addEventListener('abort', () => reject(this.toAbortError(taskId, abortSignal)), { once: true });
    });
  }

  private toAbortError(taskId: string, abortSignal: AbortSignal): Error {
    const failureReason = this.abortRegistry.getFailureReason(taskId);
    if (failureReason) return new Error(failureReason);
    return this.isTaskTimedOut(taskId) || this.isTimeoutAbort(abortSignal.reason) ? new Error('Task execution timed out') : new TaskCancelledError();
  }

  isTaskTimedOut(taskId: string): boolean {
    return this.abortRegistry.isTimedOut(taskId);
  }

  isTimeoutAbort(reason: unknown): boolean {
    return reason instanceof DOMException ? reason.name === 'TimeoutError' : reason instanceof Error && /timeout/i.test(reason.message);
  }
}

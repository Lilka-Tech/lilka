import { randomUUID } from 'node:crypto';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

export type BackgroundProcessStatus = 'running' | 'completed' | 'failed';

export type BackgroundProcess = {
  id: string;
  toolName: string;
  status: BackgroundProcessStatus;
  result?: unknown;
  error?: string;
  createdAt: number;
  completedAt?: number;
  abortController: AbortController;
};

type ProcessEntry = BackgroundProcess & {
  promise: Promise<unknown>;
  resolveWaiter: ((value: unknown) => void)[];
};

const CLEANUP_TTL_MS = 5 * 60 * 1000;

@Injectable()
export class BackgroundProcessRegistry implements OnModuleDestroy {
  private readonly processes = new Map<string, ProcessEntry>();
  private readonly parentSignalMap = new Map<AbortSignal, Set<string>>();
  private readonly cleanupTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    @InjectPinoLogger(BackgroundProcessRegistry.name)
    private readonly logger: PinoLogger,
  ) {}

  onModuleDestroy(): void {
    for (const timer of this.cleanupTimers.values()) clearTimeout(timer);
    this.cleanupTimers.clear();
    for (const entry of this.processes.values()) {
      if (entry.status === 'running') entry.abortController.abort();
    }
    this.processes.clear();
    this.parentSignalMap.clear();
  }

  register(toolName: string, executeFn: (abortSignal: AbortSignal) => Promise<unknown>, parentAbortSignal?: AbortSignal): { processId: string } {
    const id = randomUUID();
    const abortController = new AbortController();

    const entry: ProcessEntry = {
      id,
      toolName,
      status: 'running',
      createdAt: Date.now(),
      abortController,
      promise: null as never,
      resolveWaiter: [],
    };

    entry.promise = executeFn(abortController.signal)
      .then((result) => {
        entry.status = 'completed';
        entry.result = result;
        entry.completedAt = Date.now();
        for (const resolve of entry.resolveWaiter) resolve(result);
        entry.resolveWaiter = [];
        this.scheduleCleanup(id);
        return result;
      })
      .catch((error) => {
        entry.status = 'failed';
        entry.error = error instanceof Error ? error.message : String(error);
        entry.completedAt = Date.now();
        const result = { error: entry.error };
        for (const resolve of entry.resolveWaiter) resolve(result);
        entry.resolveWaiter = [];
        this.scheduleCleanup(id);
        return result;
      });

    this.processes.set(id, entry);

    if (parentAbortSignal) {
      if (!this.parentSignalMap.has(parentAbortSignal)) {
        this.parentSignalMap.set(parentAbortSignal, new Set());
        parentAbortSignal.addEventListener('abort', () => this.cancelAllForSignal(parentAbortSignal), { once: true });
      }
      this.parentSignalMap.get(parentAbortSignal)?.add(id);
    }

    this.logger.info(`registered processId="${id}" tool="${toolName}"`);
    return { processId: id };
  }

  getStatus(processId: string): { processId: string; status: BackgroundProcessStatus; result?: unknown; error?: string; toolName?: string } | null {
    const entry = this.processes.get(processId);
    if (!entry) return null;

    if (entry.status === 'completed') {
      return { processId, status: 'completed', result: entry.result, toolName: entry.toolName };
    }
    if (entry.status === 'failed') {
      return { processId, status: 'failed', error: entry.error, toolName: entry.toolName };
    }
    return { processId, status: 'running', toolName: entry.toolName };
  }

  async waitForCompletion(
    processId: string,
    abortSignal?: AbortSignal,
    timeoutMs = 120_000,
  ): Promise<{ processId: string; status: BackgroundProcessStatus; result?: unknown; error?: string }> {
    const entry = this.processes.get(processId);
    if (!entry) return { processId, status: 'failed', error: `Process "${processId}" not found` };

    if (entry.status !== 'running') {
      return entry.status === 'completed' ? { processId, status: 'completed', result: entry.result } : { processId, status: 'failed', error: entry.error };
    }

    if (abortSignal?.aborted) {
      return { processId, status: 'failed', error: 'Aborted while waiting' };
    }

    return new Promise((resolve) => {
      let settled = false;
      let waiter: (result: unknown) => void;
      const cleanupWaiter = () => {
        clearTimeout(timeout);
        abortSignal?.removeEventListener('abort', onAbort);
        entry.resolveWaiter = entry.resolveWaiter.filter((candidate) => candidate !== waiter);
      };
      const settle = (value: { processId: string; status: BackgroundProcessStatus; result?: unknown; error?: string }) => {
        if (settled) return;
        settled = true;
        cleanupWaiter();
        resolve(value);
      };
      const onAbort = () => settle({ processId, status: 'failed', error: 'Aborted while waiting' });
      const timeout = setTimeout(() => settle({ processId, status: 'failed', error: `Timed out waiting for process (${timeoutMs}ms)` }), timeoutMs);

      waiter = (result) => {
        settle(entry.status === 'completed' ? { processId, status: 'completed', result } : { processId, status: 'failed', error: entry.error });
      };
      entry.resolveWaiter.push(waiter);

      if (abortSignal) {
        abortSignal.addEventListener('abort', onAbort, { once: true });
      }
    });
  }

  private cancelAllForSignal(parentSignal: AbortSignal): void {
    const ids = this.parentSignalMap.get(parentSignal);
    if (!ids) return;
    for (const id of ids) {
      const entry = this.processes.get(id);
      if (entry?.status === 'running') {
        entry.abortController.abort();
        this.logger.info(`cancelled processId="${id}" tool="${entry.toolName}"`);
      }
    }
    this.parentSignalMap.delete(parentSignal);
  }

  private scheduleCleanup(id: string): void {
    const timer = setTimeout(() => {
      this.processes.delete(id);
      this.cleanupTimers.delete(id);
      // Clean parentSignalMap references
      for (const [signal, ids] of this.parentSignalMap) {
        ids.delete(id);
        if (ids.size === 0) this.parentSignalMap.delete(signal);
      }
    }, CLEANUP_TTL_MS);
    this.cleanupTimers.set(id, timer);
  }
}

import { randomUUID } from 'node:crypto';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

export type BackgroundProcessStatus = 'running' | 'completed' | 'failed';

export type BackgroundProcessOwnerScope = {
  projectId?: string | null;
  conversationId?: string | null;
};

export type BackgroundProcess = {
  id: string;
  toolName: string;
  status: BackgroundProcessStatus;
  result?: unknown;
  error?: string;
  createdAt: number;
  completedAt?: number;
  abortController: AbortController;
  ownerScope?: BackgroundProcessOwnerScope;
};

type ProcessEntry = BackgroundProcess & {
  promise: Promise<unknown>;
  resolveWaiter: ((value: unknown) => void)[];
};

const CLEANUP_TTL_MS = 5 * 60 * 1000;

@Injectable()
export class BackgroundProcessRegistry implements OnModuleDestroy {
  private readonly processes = new Map<string, ProcessEntry>();
  private readonly parentSignalMap = new Map<AbortSignal, { ids: Set<string>; handler: () => void }>();
  private readonly cleanupTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    @InjectPinoLogger(BackgroundProcessRegistry.name)
    private readonly logger: PinoLogger,
  ) {}

  async onModuleDestroy(): Promise<void> {
    for (const timer of this.cleanupTimers.values()) clearTimeout(timer);
    this.cleanupTimers.clear();
    for (const [signal, tracked] of this.parentSignalMap) signal.removeEventListener('abort', tracked.handler);
    this.parentSignalMap.clear();
    const entries = [...this.processes.values()];
    for (const entry of entries) {
      if (entry.status === 'running') entry.abortController.abort();
    }
    if (entries.length) {
      // Abort is cooperative: never let a tool that ignores it hang shutdown.
      await Promise.race([
        Promise.allSettled(entries.map((entry) => entry.promise)),
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 5_000);
          timer.unref?.();
        }),
      ]);
    }
    this.processes.clear();
  }

  register(
    toolName: string,
    executeFn: (abortSignal: AbortSignal) => Promise<unknown>,
    parentAbortSignal?: AbortSignal,
    ownerScope?: BackgroundProcessOwnerScope,
  ): { processId: string } {
    const id = randomUUID();
    const abortController = new AbortController();

    const entry: ProcessEntry = {
      id,
      toolName,
      status: 'running',
      createdAt: Date.now(),
      abortController,
      ownerScope,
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
      let tracked = this.parentSignalMap.get(parentAbortSignal);
      if (!tracked) {
        const handler = () => this.cancelAllForSignal(parentAbortSignal);
        tracked = { ids: new Set(), handler };
        this.parentSignalMap.set(parentAbortSignal, tracked);
        parentAbortSignal.addEventListener('abort', handler, { once: true });
      }
      tracked.ids.add(id);
    }

    this.logger.info(`registered processId="${id}" tool="${toolName}"`);
    return { processId: id };
  }

  private isAccessibleBy(entry: ProcessEntry, scope?: BackgroundProcessOwnerScope): boolean {
    if (!entry.ownerScope || !scope) return true;
    if (entry.ownerScope.projectId && scope.projectId && entry.ownerScope.projectId !== scope.projectId) return false;
    if (entry.ownerScope.conversationId && scope.conversationId && entry.ownerScope.conversationId !== scope.conversationId) return false;
    return true;
  }

  getStatus(
    processId: string,
    ownerScope?: BackgroundProcessOwnerScope,
  ): { processId: string; status: BackgroundProcessStatus; result?: unknown; error?: string; toolName?: string } | null {
    const entry = this.processes.get(processId);
    if (!entry || !this.isAccessibleBy(entry, ownerScope)) return null;

    if (entry.status === 'completed') {
      return { processId, status: 'completed', result: entry.result, toolName: entry.toolName };
    }
    if (entry.status === 'failed') {
      return { processId, status: 'failed', error: entry.error, toolName: entry.toolName };
    }
    return { processId, status: 'running', toolName: entry.toolName };
  }

  private parseOptionalTimeoutMs(timeoutMs?: number): number | undefined {
    return typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : undefined;
  }

  private toSettledResult(
    processId: string,
    entry: ProcessEntry,
    result?: unknown,
  ): { processId: string; status: BackgroundProcessStatus; result?: unknown; error?: string } {
    if (entry.status === 'completed') {
      return { processId, status: 'completed', result: result !== undefined ? result : entry.result };
    }
    return { processId, status: 'failed', error: entry.error };
  }

  async waitForCompletion(
    processId: string,
    abortSignal?: AbortSignal,
    timeoutMs?: number,
    ownerScope?: BackgroundProcessOwnerScope,
  ): Promise<{ processId: string; status: BackgroundProcessStatus; result?: unknown; error?: string }> {
    const entry = this.processes.get(processId);
    if (!entry || !this.isAccessibleBy(entry, ownerScope)) return { processId, status: 'failed', error: `Process "${processId}" not found` };
    if (entry.status !== 'running') return this.toSettledResult(processId, entry);
    if (abortSignal?.aborted) return { processId, status: 'failed', error: 'Aborted while waiting' };

    const effectiveTimeoutMs = this.parseOptionalTimeoutMs(timeoutMs);
    return new Promise((resolve) => {
      let settled = false;
      let waiter: (result: unknown) => void;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const settle = (value: { processId: string; status: BackgroundProcessStatus; result?: unknown; error?: string }) => {
        if (settled) return;
        settled = true;
        if (timeout !== undefined) clearTimeout(timeout);
        abortSignal?.removeEventListener('abort', onAbort);
        entry.resolveWaiter = entry.resolveWaiter.filter((candidate) => candidate !== waiter);
        resolve(value);
      };
      const onAbort = () => settle({ processId, status: 'failed', error: 'Aborted while waiting' });
      if (effectiveTimeoutMs !== undefined) {
        timeout = setTimeout(
          () => settle({ processId, status: 'failed', error: `Timed out waiting for process (${effectiveTimeoutMs}ms)` }),
          effectiveTimeoutMs,
        );
      }
      waiter = (result) => settle(this.toSettledResult(processId, entry, result));
      entry.resolveWaiter.push(waiter);
      abortSignal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  private cancelAllForSignal(parentSignal: AbortSignal): void {
    const tracked = this.parentSignalMap.get(parentSignal);
    if (!tracked) return;
    parentSignal.removeEventListener('abort', tracked.handler);
    for (const id of tracked.ids) {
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
      for (const [signal, tracked] of this.parentSignalMap) {
        tracked.ids.delete(id);
        if (tracked.ids.size === 0) {
          signal.removeEventListener('abort', tracked.handler);
          this.parentSignalMap.delete(signal);
        }
      }
    }, CLEANUP_TTL_MS);
    this.cleanupTimers.set(id, timer);
  }
}

import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { DataSource } from 'typeorm';
import type { HookRuntimeEvent } from '@/server/lilka/hooks/application/runtime';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import type { EmittableLifecycleEvent } from '../../domain/services/stable-agent-lifecycle';

export interface HookTraceDelivery {
  version: 1;
  boundary: EmittableLifecycleEvent;
  runtime?: HookRuntimeEvent;
}

/** Durable diagnostic delivery only. Recovery never executes a hook action. */
export class HookTraceOutbox {
  private sequence = 0;
  private scanAfter?: string;
  // nestjs-doctor-ignore-next-line architecture/no-manual-instantiation
  private readonly redaction = new TraceRedactionService();
  readonly root: string | null;

  constructor(db: DataSource) {
    const database = db.options?.database;
    this.root = typeof database === 'string' && database !== ':memory:' ? join(dirname(database), `${basename(database)}.hook-trace-outbox`) : null;
  }

  async enqueue(boundary: EmittableLifecycleEvent, runtime?: HookRuntimeEvent): Promise<string | null> {
    if (!this.root || !boundary.projectId) return null;
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    if (!(await lstat(this.root)).isDirectory()) throw new Error('HOOK_TRACE_OUTBOX_INVALID_DIRECTORY');
    // AbortSignal and arbitrary runtime handles must not enter persisted state.
    const { signal: _signal, ...context } = boundary;
    const entry = this.redaction.sanitizeExactRecord({
      version: 1,
      boundary: context,
      ...(runtime ? { runtime } : {}),
    });
    const data = JSON.stringify(entry);
    if (Buffer.byteLength(data) > 256 * 1024) throw new Error('HOOK_TRACE_OUTBOX_ENTRY_TOO_LARGE');
    const name = `${Date.now()}-${String(this.sequence++).padStart(10, '0')}-${randomUUID()}.json`;
    const target = join(this.root, name);
    const temporary = `${target}.tmp`;
    try {
      const file = await open(temporary, 'wx', 0o600);
      try {
        await file.writeFile(data);
        await file.sync();
      } finally {
        await file.close();
      }
      await rename(temporary, target);
      await this.syncDirectory();
      return target;
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
    }
  }

  async deliveries(): Promise<Array<{ path: string; entry: HookTraceDelivery | null }>> {
    if (!this.root) return [];
    const names = await readdir(this.root).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const result: Array<{ path: string; entry: HookTraceDelivery | null }> = [];
    const ordered = names.filter((name) => /^\d+-\d+-[a-f0-9-]+\.json$/.test(name)).sort();
    const start = this.scanAfter ? ordered.findIndex((name) => name > this.scanAfter!) : 0;
    const batch = ordered.slice(start < 0 ? 0 : start, (start < 0 ? 0 : start) + 500);
    this.scanAfter = batch.at(-1);
    for (const name of batch) {
      const path = join(this.root, name);
      let invalidContent = false;
      try {
        const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
        let raw: string;
        try {
          if ((await file.stat()).size > 256 * 1024) {
            invalidContent = true;
            throw new Error('HOOK_TRACE_OUTBOX_ENTRY_TOO_LARGE');
          }
          raw = await file.readFile('utf8');
        } finally {
          await file.close();
        }
        invalidContent = true;
        const entry = JSON.parse(raw) as HookTraceDelivery;
        if (
          entry.version !== 1 ||
          !entry.boundary?.projectId ||
          !entry.boundary.operationId ||
          !['run', 'turn', 'tool', 'context'].includes(entry.boundary.boundary) ||
          !['before', 'after', 'error', 'cancel'].includes(entry.boundary.phase)
        )
          throw new Error('HOOK_TRACE_OUTBOX_INVALID_ENTRY');
        if (
          entry.runtime &&
          (!entry.runtime.hookExecutionId || !['started', 'skipped', 'completed', 'failed', 'cancelled', 'reaction_failed'].includes(entry.runtime.status))
        )
          throw new Error('HOOK_TRACE_OUTBOX_INVALID_EVENT');
        result.push({ path, entry });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        // Preserve evidence while allowing later batches to advance past poison entries.
        // A transient filesystem failure is not evidence of corrupt content.
        if (invalidContent) {
          await rename(path, `${path}.invalid`).catch((failure: NodeJS.ErrnoException) => {
            if (failure.code !== 'ENOENT') throw failure;
          });
          await this.syncDirectory();
        }
        result.push({ path, entry: null });
      }
    }
    return result;
  }

  async acknowledge(path: string | null): Promise<void> {
    if (!path || !this.root) return;
    if (dirname(path) !== this.root) throw new Error('HOOK_TRACE_OUTBOX_INVALID_PATH');
    await unlink(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    await this.syncDirectory();
  }

  private async syncDirectory(): Promise<void> {
    if (!this.root) return;
    const directory = await open(this.root, 'r');
    try {
      await directory.sync();
    } finally {
      await directory.close();
    }
  }
}

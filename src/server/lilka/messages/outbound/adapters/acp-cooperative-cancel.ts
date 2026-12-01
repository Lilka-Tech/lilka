import type { Interface } from 'node:readline';
import { reserveStreamBytes, runRetentionBudget, StreamCapacityError } from '@/server/shared/helpers/http/stream-resource-budget';
import { jsonEncodingAllowance } from '@/server/shared/helpers/http/transport-owner';
import type { AcpProcess } from './acp-process-manager.adapter';
import type { AcpPromptCursor } from './acp-prompt-cursor';

type PendingWrite = { promise: Promise<void>; afterOwnedExit: () => void };
type Input = {
  process: AcpProcess;
  readline: Pick<Interface, 'close'> & { closed?: Promise<void> };
  cursor: AcpPromptCursor;
  sessionId: string;
  requestId: number;
  signal?: AbortSignal;
  graceMs?: number;
  active?: boolean;
};
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
/** Bounded active-prompt cancellation, not setup retry or a second inference. */
export class AcpCooperativeCancel {
  private readonly writes = new Set<PendingWrite>();
  private readonly humans = new Set<Promise<void>>();
  private readonly releaseBase: () => void;
  private cancellation?: Promise<void>;
  private cancellationStarted = false;
  private drainOperation?: Promise<void>;
  private termination?: Promise<void>;
  private exited = false;
  private released = false;
  private settled = false;
  private promptResponseComplete = false;
  private activated = false;
  private cooperative = false;
  private sent = false;
  private writeFailure = false;
  private frames = 0;
  private bytes = 0;
  private readonly onProcessClose = () => {
    const pending = this.cancellation ?? Promise.resolve();
    // A failed termination proof can settle after the child close event itself.
    // Retry only after that pending proof settles, with the same fenced cursor.
    void pending
      .catch(() => undefined)
      .then(() => {
        if (this.cancellationStarted && !this.exited && !this.settled) return this.cancel();
      })
      .catch(() => {
        /* Original failure remains observed by settle()/caller. */
      });
  };
  private readonly onAbort = () => {
    if (this.promptResponseComplete) return;
    void this.cancel().catch(() => {
      /* Awaited by prompt finally; retain failure without unhandled rejection. */
    });
  };
  constructor(private readonly input: Input) {
    this.releaseBase = reserveStreamBytes(runRetentionBudget, 1024);
    if (input.active !== false) this.activate();
  }
  activate(): void {
    if (this.activated || this.settled) return;
    this.activated = true;
    this.input.process.child?.once('close', this.onProcessClose);
    this.input.signal?.addEventListener('abort', this.onAbort, { once: true });
    if (this.input.signal?.aborted) this.onAbort();
  }
  beginHumanResponse(): () => void {
    if (this.humans.size >= 2) throw new StreamCapacityError('ACP pending human response capacity exceeded');
    const release = reserveStreamBytes(runRetentionBudget, 512);
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    this.humans.add(promise);
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.humans.delete(promise);
      release();
      resolve();
    };
  }
  writeHumanResult(id: number | string, result: unknown): Promise<void> {
    return this.write({ jsonrpc: '2.0', id, result });
  }
  private write(packet: unknown): Promise<void> {
    if (this.writes.size >= 4) throw new StreamCapacityError('ACP cancellation write capacity exceeded');
    const amount = jsonEncodingAllowance(packet);
    const release = reserveStreamBytes(runRetentionBudget, amount);
    let encoded: string;
    try {
      encoded = JSON.stringify(packet) + '\n';
    } catch (error) {
      release();
      throw error;
    }
    let resolve!: () => void, reject!: (error: unknown) => void;
    const promise = new Promise<void>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    let settled = false,
      streamClosed = false;
    const stream = this.input.process.stdin;
    const dispose = () => {
      if (
        !this.exited ||
        !streamClosed ||
        !('destroyed' in stream) ||
        stream.destroyed !== true ||
        !('writableLength' in stream) ||
        stream.writableLength !== 0
      )
        return;
      finish();
    };
    const finish = (error?: Error | null) => {
      if (settled) return;
      settled = true;
      stream.removeListener('close', close);
      this.writes.delete(owner);
      release();
      if (error) {
        this.writeFailure = true;
        reject(error);
      } else resolve();
    };
    const close = () => {
      streamClosed = true;
      dispose();
    };
    const owner: PendingWrite = {
      promise,
      afterOwnedExit: () => {
        if ('closed' in stream && stream.closed === true) streamClosed = true;
        dispose();
      },
    };
    this.writes.add(owner);
    stream.once('close', close);
    // Other callers may not await a late human reply after abort. This observer
    // does not replace the real callback/disposal ownership or hide its status.
    void promise.catch(() => {});
    try {
      stream.write(encoded, (error) => finish(error));
    } catch (error) {
      finish(error instanceof Error ? error : new Error(String(error)));
    }
    owner.afterOwnedExit();
    return promise;
  }
  private async drain(): Promise<void> {
    while (true) {
      const next = await this.input.cursor.cancelNext();
      if (!next || next.done) return;
      const bytes = Buffer.byteLength(next.value);
      if (++this.frames > 32 || bytes > 65536 || this.bytes + bytes > 262144)
        throw new StreamCapacityError('ACP cancellation drain exceeds bounded frames/bytes');
      this.bytes += bytes;
      const release = reserveStreamBytes(runRetentionBudget, bytes * 4 + 256);
      try {
        const message = record(JSON.parse(next.value));
        if (message?.id !== this.input.requestId || message.method) continue;
        if (record(message.result)?.stopReason === 'cancelled') {
          this.cooperative = true;
          return;
        }
        // No normal completion, tail, incoming tool or new question is dispatched.
      } finally {
        release();
      }
    }
  }
  markPromptResponseComplete(): void {
    this.promptResponseComplete = true;
    this.input.signal?.removeEventListener('abort', this.onAbort);
  }
  cancel(): Promise<void> {
    if (this.promptResponseComplete && !this.cancellationStarted) return Promise.resolve();
    if (this.cancellation) return this.cancellation;
    this.cancellation = Promise.resolve().then(async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let drain = this.drainOperation;
      try {
        if (!this.cancellationStarted) {
          this.cancellationStarted = true;
          const packet = {
            jsonrpc: '2.0',
            method: 'session/cancel',
            params: { sessionId: this.input.sessionId },
          };
          if (jsonEncodingAllowance(packet) > 262144) throw new StreamCapacityError('ACP cancel notification exceeds bounded control frame');
          const write = this.write(packet);
          this.sent = true;
          drain = this.drain();
          this.drainOperation = drain;
          void drain.catch(() => {});
          const complete = Promise.all([write, drain, ...this.humans]);
          void complete.catch(() => {});
          await Promise.race([
            complete,
            new Promise<void>((resolve) => {
              timer = setTimeout(resolve, this.input.graceMs ?? 500);
            }),
          ]);
        }
      } catch {
        this.writeFailure = true;
      } finally {
        clearTimeout(timer);
        // Fence additional raw reads BEFORE terminating. Existing reads/writes
        // remain charged until real callback or owned-exit disposal.
        this.input.cursor.stopNewReads();
        await this.terminate();
        if (drain) await drain.catch(() => {});
        await this.input.cursor.settlePending();
        await Promise.allSettled([...this.writes].map((write) => write.promise));
        await Promise.all([...this.humans]);
      }
    });
    const operation = this.cancellation;
    void operation.catch(() => {
      if (this.cancellation === operation) this.cancellation = undefined;
    });
    return operation;
  }
  private terminate(): Promise<void> {
    if (this.termination) return this.termination;
    this.termination = (async () => {
      if (this.input.process.terminate) await this.input.process.terminate();
      else {
        const child = this.input.process.child;
        const exit =
          child.exitCode != null || child.signalCode != null
            ? Promise.resolve()
            : new Promise<void>((resolve, reject) => {
                child.once('close', () => resolve());
                child.once('error', reject);
              });
        this.input.process.kill();
        await exit;
      }
      this.exited = true;
      this.input.readline.close();
      await this.input.readline.closed;
      for (const write of this.writes) write.afterOwnedExit();
    })();
    const operation = this.termination;
    void operation.catch(() => {
      if (this.termination === operation) this.termination = undefined;
    });
    return operation;
  }
  async settle(): Promise<void> {
    if (this.settled) return;
    this.input.signal?.removeEventListener('abort', this.onAbort);
    try {
      if (this.cancellationStarted || (this.activated && !this.promptResponseComplete)) await this.cancel();
      else await Promise.all([...this.writes].map((write) => write.promise));
    } finally {
      if (!this.released && (!this.cancellationStarted || this.exited)) {
        this.released = true;
        this.releaseBase();
        this.settled = true;
        this.input.process.child?.removeListener('close', this.onProcessClose);
      }
    }
  }
  snapshot() {
    return {
      sent: this.sent,
      cooperative: this.cooperative,
      ownedExit: this.exited,
      writeFailure: this.writeFailure,
      pendingWrites: this.writes.size,
      pendingHumans: this.humans.size,
      frames: this.frames,
      bytes: this.bytes,
    };
  }
}

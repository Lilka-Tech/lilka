import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { AdmissionJournal } from './admission-journal';
/** Leases cover provider computation only; waiting on tools/children never owns a provider lease. */
export class AdmissionRejectedError extends Error {
  constructor(readonly code: 'ADMISSION_QUEUE_FULL' | 'ADMISSION_CANCELLED') {
    super(code);
  }
}
export type AdmissionScope = { team: string; provider: string; signal?: AbortSignal; beforeDispatch?: () => Promise<void> | void; journal?: AdmissionJournal };
export type AdmissionLease = { release(): void | Promise<void> };
type Waiting = AdmissionScope & { resolve(lease: AdmissionLease): void; reject(error: unknown): void; cleanup(): void };
export class ExecutionAdmission {
  private running = 0;
  private pending = 0;
  private durabilityFailure: string | null = null;
  private teams = new Map<string, number>();
  private providers = new Map<string, number>();
  private queue: Waiting[] = [];
  constructor(readonly limits = { desktop: 8, team: 4, provider: 4, queued: 256 }) {
    if (Object.values(limits).some((value) => !Number.isSafeInteger(value) || value < 1)) throw new Error('ADMISSION_INVALID_LIMIT');
  }
  snapshot() {
    return {
      running: this.running,
      pending: this.pending,
      durabilityFailure: this.durabilityFailure,
      queued: this.queue.length,
      teams: Object.fromEntries(this.teams),
      providers: Object.fromEntries(this.providers),
    };
  }
  acquire(scope: AdmissionScope): Promise<AdmissionLease> {
    if (!scope.team || !scope.provider || Buffer.byteLength(scope.team) > 256 || Buffer.byteLength(scope.provider) > 256)
      return Promise.reject(new Error('ADMISSION_SCOPE_INVALID'));
    if (scope.signal?.aborted) return Promise.reject(new AdmissionRejectedError('ADMISSION_CANCELLED'));
    if (this.pending + this.running >= this.limits.queued + this.limits.desktop) return Promise.reject(new AdmissionRejectedError('ADMISSION_QUEUE_FULL'));
    this.pending++;
    const requestId = randomUUID();
    return new Promise((resolve, reject) => {
      let phase: 'initial' | 'queued' | 'granting' | 'running' | 'done' = 'initial';
      let entry: Waiting;
      let reservation = true;
      const complete = () => {
        if (reservation) {
          reservation = false;
          this.pending--;
          scope.signal?.removeEventListener('abort', abort);
        }
      };
      const fail = (error: unknown) => {
        this.durabilityFailure = error instanceof Error ? error.message.slice(0, 256) : 'ADMISSION_DURABILITY_FAILED';
        reject(error);
        complete();
      };
      const durableCancel = async () => {
        try {
          await scope.journal?.record(requestId, scope, 'cancelled');
        } catch (error) {
          fail(error);
        } finally {
          complete();
        }
      };
      const abort = () => {
        // The signal is the dispatch fence. Storage still owns its bounded reservation until settled.
        reject(new AdmissionRejectedError('ADMISSION_CANCELLED'));
        if (phase === 'queued') {
          const index = this.queue.indexOf(entry);
          if (index >= 0) this.queue.splice(index, 1);
          phase = 'done';
          void durableCancel();
          this.drain();
        }
      };
      scope.signal?.addEventListener('abort', abort, { once: true });
      const grant = (lease: AdmissionLease) => {
        phase = 'granting';
        let released: Promise<void> | undefined;
        const release = () => {
          if (released) return released;
          const recorded = scope.journal?.record(requestId, scope, 'suspended') ?? Promise.resolve();
          lease.release();
          released = recorded;
          return recorded;
        };
        void (async () => {
          try {
            await scope.journal?.record(requestId, scope, 'running');
            if (scope.signal?.aborted) {
              await release();
              await durableCancel();
            } else {
              phase = 'running';
              complete();
              resolve({ release });
            }
          } catch (error) {
            lease.release();
            fail(error);
          } finally {
            if (phase !== 'running') complete();
          }
        })();
      };
      entry = { ...scope, resolve: grant, reject: abort, cleanup: () => {} };
      void (async () => {
        try {
          await scope.journal?.record(requestId, scope, 'queued');
          if (scope.signal?.aborted) {
            phase = 'done';
            await durableCancel();
            return;
          }
          if (this.queue.length >= this.limits.queued) {
            await scope.journal?.record(requestId, scope, 'failed');
            complete();
            reject(new AdmissionRejectedError('ADMISSION_QUEUE_FULL'));
            return;
          }
          phase = 'queued';
          this.queue.push(entry);
          this.drain();
        } catch (error) {
          fail(error);
        }
      })();
    });
  }
  private count(map: Map<string, number>, key: string, delta: number) {
    const next = (map.get(key) ?? 0) + delta;
    if (next) map.set(key, next);
    else map.delete(key);
  }
  private drain() {
    // Oldest eligible request first. A saturated provider never blocks independent providers.
    for (let index = 0; index < this.queue.length && this.running < this.limits.desktop; ) {
      const entry = this.queue[index];
      if (entry.signal?.aborted) {
        this.queue.splice(index, 1);
        entry.cleanup();
        entry.reject(new AdmissionRejectedError('ADMISSION_CANCELLED'));
        continue;
      }
      if ((this.teams.get(entry.team) ?? 0) >= this.limits.team || (this.providers.get(entry.provider) ?? 0) >= this.limits.provider) {
        index++;
        continue;
      }
      this.queue.splice(index, 1);
      entry.cleanup();
      this.running++;
      this.count(this.teams, entry.team, 1);
      this.count(this.providers, entry.provider, 1);
      let released = false;
      const lease = {
        release: () => {
          if (released) return;
          released = true;
          this.running--;
          this.count(this.teams, entry.team, -1);
          this.count(this.providers, entry.provider, -1);
          this.drain();
        },
      };
      entry.resolve(lease);
    }
  }
}
export type AdmissionLimits = { desktop: number; team: number; provider: number; queued: number };
export function readAdmissionLimits(env: Record<string, string | undefined> = process.env): AdmissionLimits {
  const read = (key: string, fallback: number) => {
    const raw = env[key];
    if (raw === undefined) return fallback;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(`ADMISSION_INVALID_LIMIT:${key}`);
    return value;
  };
  return {
    desktop: read('LILKA_EXECUTION_MAX_DESKTOP', 8),
    team: read('LILKA_EXECUTION_MAX_TEAM', 4),
    provider: read('LILKA_EXECUTION_MAX_PROVIDER', 4),
    queued: read('LILKA_EXECUTION_MAX_QUEUED', 256),
  };
}
export const desktopExecutionAdmission = new ExecutionAdmission(readAdmissionLimits());

/** Opaque engine prompt phases keep process/tool ownership separate from the inference lease. */
export class InferencePhaseAdmission {
  private lease?: AdmissionLease;
  private acquiring?: Promise<void>;
  private closed = new AbortController();
  private pendingTools = new Set<string>();
  constructor(
    private scope: AdmissionScope,
    private admission = desktopExecutionAdmission,
  ) {}
  async enter(): Promise<void> {
    if (this.closed.signal.aborted) throw new AdmissionRejectedError('ADMISSION_CANCELLED');
    if (this.lease || this.pendingTools.size) return;
    if (this.acquiring) return this.acquiring;
    const signal = this.scope.signal ? AbortSignal.any([this.scope.signal, this.closed.signal]) : this.closed.signal;
    this.acquiring = (async () => {
      const lease = await this.admission.acquire({ ...this.scope, signal });
      if (signal.aborted) {
        await lease.release();
        throw new AdmissionRejectedError('ADMISSION_CANCELLED');
      }
      if (this.pendingTools.size) await lease.release();
      else this.lease = lease;
    })();
    try {
      await this.acquiring;
    } finally {
      this.acquiring = undefined;
    }
  }
  async toolStarted(id: string) {
    if (!id || Buffer.byteLength(id) > 256 || (!this.pendingTools.has(id) && this.pendingTools.size >= 256)) throw new Error('ADMISSION_TOOL_BUDGET');
    this.pendingTools.add(id);
    const lease = this.lease;
    this.lease = undefined;
    await lease?.release();
  }
  async toolFinished(id: string) {
    this.pendingTools.delete(id);
    if (!this.pendingTools.size) await this.enter();
  }
  async endTurn() {
    const lease = this.lease;
    this.lease = undefined;
    this.pendingTools.clear();
    await lease?.release();
  }
  async close() {
    this.closed.abort();
    await this.endTurn();
  }
}

const ROUTER_CONCRETE_ADMISSION = Symbol('router-concrete-provider-admission');
const routerAdmissionContext = new AsyncLocalStorage<{ scope: AdmissionScope; admission: ExecutionAdmission }>();

/** Only RouterModelFactory marks composites whose every concrete boundary is admitted. */
export function markRouterAdmissionBoundary<T extends object>(model: T): T {
  Object.defineProperty(model, ROUTER_CONCRETE_ADMISSION, { value: true });
  return model;
}
export function admittedRouterParticipant<T extends object>(model: T, fallback: AdmissionScope): T {
  return new Proxy(model, {
    get(target, property) {
      if (property !== 'doGenerate' && property !== 'doStream') return Reflect.get(target, property, target);
      return (options: { abortSignal?: AbortSignal }) => {
        const inherited = routerAdmissionContext.getStore();
        const scoped = admittedLanguageModel(
          target,
          { ...(inherited?.scope ?? fallback), provider: fallback.provider, journal: fallback.journal ?? inherited?.scope.journal },
          inherited?.admission ?? desktopExecutionAdmission,
        );
        const method: unknown = Reflect.get(scoped, property);
        if (typeof method !== 'function') throw new Error('ADMISSION_PROVIDER_METHOD_INVALID');
        return Reflect.apply(method, scoped, [options]);
      };
    },
  });
}
export async function runAdmittedRouterOperation<T>(fallback: AdmissionScope, operation: (signal?: AbortSignal) => Promise<T>): Promise<T> {
  const inherited = routerAdmissionContext.getStore();
  const scope = { ...(inherited?.scope ?? fallback), provider: fallback.provider, journal: fallback.journal ?? inherited?.scope.journal };
  const signal = scope.signal && fallback.signal ? AbortSignal.any([scope.signal, fallback.signal]) : (scope.signal ?? fallback.signal);
  const lease = await (inherited?.admission ?? desktopExecutionAdmission).acquire({ ...scope, signal });
  try {
    if (signal?.aborted) throw new AdmissionRejectedError('ADMISSION_CANCELLED');
    await scope.beforeDispatch?.();
    if (signal?.aborted) throw new AdmissionRejectedError('ADMISSION_CANCELLED');
    return await operation(signal);
  } finally {
    await lease.release();
  }
}

/** Wrap each SDK provider call, including subsequent tool-loop steps. No SDK-loop slot is held. */
export function admittedLanguageModel<T extends object>(model: T, scope: AdmissionScope, admission = desktopExecutionAdmission): T {
  return new Proxy(model, {
    get(target, property, receiver) {
      if (property !== 'doStream' && property !== 'doGenerate') return Reflect.get(target, property, target);
      return async (options: { abortSignal?: AbortSignal } = {}) => {
        const signal = scope.signal && options.abortSignal ? AbortSignal.any([scope.signal, options.abortSignal]) : (scope.signal ?? options.abortSignal);
        if (Reflect.get(target, ROUTER_CONCRETE_ADMISSION) === true) {
          if (signal?.aborted) throw new AdmissionRejectedError('ADMISSION_CANCELLED');
          const cancellation = new AbortController();
          const routedSignal = signal ? AbortSignal.any([signal, cancellation.signal]) : cancellation.signal;
          const method: unknown = Reflect.get(target, property);
          if (typeof method !== 'function') throw new Error('ADMISSION_PROVIDER_METHOD_INVALID');
          // A composite owns no inference lease while its concrete calls queue.
          const result = await routerAdmissionContext.run({ scope: { ...scope, signal: routedSignal }, admission }, () =>
            Reflect.apply(method, target, [{ ...options, abortSignal: routedSignal }]),
          );
          if (property === 'doGenerate') return result;
          const reader = result.stream.getReader();
          return {
            ...result,
            stream: new ReadableStream({
              async pull(controller) {
                try {
                  const next = await reader.read();
                  if (next.done) controller.close();
                  else controller.enqueue(next.value);
                } catch (error) {
                  controller.error(error);
                }
              },
              async cancel(reason) {
                cancellation.abort(reason);
                await reader.cancel(reason);
              },
            }),
          };
        }
        const lease = await admission.acquire({ ...scope, signal });
        try {
          // Cancellation may win after the grant Promise resolves but before this continuation dispatches.
          if (signal?.aborted) throw new AdmissionRejectedError('ADMISSION_CANCELLED');
          await scope.beforeDispatch?.();
          if (signal?.aborted) throw new AdmissionRejectedError('ADMISSION_CANCELLED');
          const method: unknown = Reflect.get(target, property);
          if (typeof method !== 'function') throw new Error('ADMISSION_PROVIDER_METHOD_INVALID');
          const result = await Reflect.apply(method, target, [{ ...options, abortSignal: signal }]);
          if (property === 'doGenerate') {
            await lease.release();
            return result;
          }
          const reader = result.stream.getReader();
          let finished = false;
          let outputController: ReadableStreamDefaultController | undefined;
          const finish = async () => {
            if (finished) return;
            finished = true;
            signal?.removeEventListener('abort', abort);
            await lease.release();
          };
          let cancellation: Promise<void> | undefined;
          const cancel = (reason: unknown) =>
            (cancellation ??= (async () => {
              await reader.cancel(reason);
              await finish();
            })());
          const abort = () => {
            void cancel(signal?.reason).catch((error) => outputController?.error(error));
          };
          signal?.addEventListener('abort', abort, { once: true });
          const stream = new ReadableStream({
            start(controller) {
              outputController = controller;
            },
            async pull(controller) {
              try {
                const next = await reader.read();
                if (next.done) {
                  if (cancellation) await cancellation;
                  else await finish();
                  controller.close();
                } else controller.enqueue(next.value);
              } catch (error) {
                if (cancellation) {
                  try {
                    await cancellation;
                  } catch (cancelError) {
                    controller.error(cancelError);
                    return;
                  }
                } else await finish();
                controller.error(error);
              }
            },
            async cancel(reason) {
              await cancel(reason);
            },
          });
          if (signal?.aborted) abort();
          return { ...result, stream };
        } catch (error) {
          await lease.release();
          throw error;
        }
      };
    },
  });
}

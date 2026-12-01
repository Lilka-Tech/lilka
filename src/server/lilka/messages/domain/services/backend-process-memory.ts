/**  Metadata sampling: no GC, inspector, environment or canonical content. */
export type BackendProcessMemory =
  | {
      status: 'available';
      runtime: 'bun' | 'node';
      pid: number;
      observedAt: string;
      rss: number;
      heapUsed: number;
      heapTotal: number;
      external: number;
      arrayBuffers?: number;
      logicalPayloadAccounting: false;
    }
  | {
      status: 'unavailable';
      runtime: 'bun' | 'node';
      pid: number;
      observedAt: string;
      reason: 'runtime-memory-api-unavailable' | 'runtime-memory-sample-failed' | 'runtime-memory-sample-invalid';
    };
export function backendProcessMemory(): BackendProcessMemory {
  const runtime = 'Bun' in globalThis ? ('bun' as const) : ('node' as const);
  const metadata = { runtime, pid: process.pid, observedAt: new Date().toISOString() };
  if (typeof process.memoryUsage !== 'function') return { ...metadata, status: 'unavailable', reason: 'runtime-memory-api-unavailable' };
  try {
    const sample = process.memoryUsage();
    const valid = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
    if (![sample.rss, sample.heapUsed, sample.heapTotal, sample.external].every(valid))
      return { ...metadata, status: 'unavailable', reason: 'runtime-memory-sample-invalid' };
    return {
      ...metadata,
      status: 'available',
      rss: sample.rss,
      heapUsed: sample.heapUsed,
      heapTotal: sample.heapTotal,
      external: sample.external,
      ...(valid(sample.arrayBuffers) ? { arrayBuffers: sample.arrayBuffers } : {}),
      logicalPayloadAccounting: false,
    };
  } catch {
    return { ...metadata, status: 'unavailable', reason: 'runtime-memory-sample-failed' };
  }
}
// Integration: resourceDiagnostics() returns backendProcessMemory: backendProcessMemory()
// alongside streams/storage/dialogueStorage. Schema z.custom infers return type.
// Harness must allow ONLY this finite metadata shape and sample it at checkpoints.
// Values are process allocator counters, not a sum/equivalent of RSS/footprint or logical stages.
// Missing arrayBuffers is omitted, never synthesized as0. Invalid required field => unavailable.

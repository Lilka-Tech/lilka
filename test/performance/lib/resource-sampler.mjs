// Process resource sampler for the Lilka performance harness.
//
// Two complementary sources of truth:
//   * In-process: process.memoryUsage() + process.cpuUsage() for the current
//     Bun/Node worker running a bench. Cheap, high-resolution, no spawning.
//   * Out-of-process: `ps` over a process group (matches the approach already
//     used by test/scripts/diagnose-dev-memory.mjs and run-bounded-command.mjs)
//     for sampling a spawned server / Electron tree.
//
// Everything is best-effort: sampling must never throw into the workload.

import { execFileSync } from 'node:child_process';

const BYTES_PER_MIB = 1024 * 1024;

/** @returns {number} */
export function nowMs() {
  return Number(process.hrtime.bigint()) / 1e6;
}

/**
 * Snapshot of the current process memory in MiB plus raw byte fields.
 * @returns {{ rssMiB: number, heapUsedMiB: number, heapTotalMiB: number, externalMiB: number, arrayBuffersMiB: number, raw: NodeJS.MemoryUsage }}
 */
export function memorySnapshot() {
  const usage = process.memoryUsage();
  return {
    rssMiB: usage.rss / BYTES_PER_MIB,
    heapUsedMiB: usage.heapUsed / BYTES_PER_MIB,
    heapTotalMiB: usage.heapTotal / BYTES_PER_MIB,
    externalMiB: usage.external / BYTES_PER_MIB,
    arrayBuffersMiB: (usage.arrayBuffers ?? 0) / BYTES_PER_MIB,
    raw: usage,
  };
}

/**
 * A CPU meter that reports per-interval user/system CPU time as a percentage of
 * a single core. Call start(), do work, then read().
 */
export class CpuMeter {
  #lastCpu;
  #lastAt;

  start() {
    this.#lastCpu = process.cpuUsage();
    this.#lastAt = nowMs();
    return this;
  }

  /**
   * @returns {{ userMs: number, systemMs: number, totalMs: number, wallMs: number, cpuPercent: number }}
   */
  read() {
    const deltaCpu = process.cpuUsage(this.#lastCpu);
    const wallMs = nowMs() - this.#lastAt;
    const userMs = deltaCpu.user / 1000;
    const systemMs = deltaCpu.system / 1000;
    const totalMs = userMs + systemMs;
    return {
      userMs,
      systemMs,
      totalMs,
      wallMs,
      cpuPercent: wallMs > 0 ? (totalMs / wallMs) * 100 : 0,
    };
  }
}

/**
 * Resident-set + process-count aggregation over a spawned process group.
 * Mirrors test/scripts/run-bounded-command.mjs so numbers are comparable.
 * @param {number} processGroupId
 * @returns {{ rssMiB: number, processCount: number }}
 */
export function processGroupResources(processGroupId) {
  if (process.platform === 'win32') return { rssMiB: 0, processCount: 0 };
  try {
    const output = execFileSync('ps', ['-axo', 'pgid=,rss='], { encoding: 'utf8' });
    const result = output.split('\n').reduce(
      (accumulator, line) => {
        const [pgid, rss] = line.trim().split(/\s+/).map(Number);
        if (pgid === processGroupId && Number.isFinite(rss)) {
          accumulator.rssKiB += rss;
          accumulator.processCount += 1;
        }
        return accumulator;
      },
      { rssKiB: 0, processCount: 0 },
    );
    return { rssMiB: result.rssKiB / 1024, processCount: result.processCount };
  } catch {
    return { rssMiB: 0, processCount: 0 };
  }
}

/**
 * Periodically samples an in-process metric callback on a timer and records the
 * time series. Use it to observe RSS/heap during a long-running workload.
 */
export class ResourceSampler {
  #intervalMs;
  #samples = [];
  #timer;
  #startedAt = 0;

  constructor(intervalMs = 250) {
    this.#intervalMs = intervalMs;
  }

  start() {
    this.#startedAt = nowMs();
    this.#samples = [];
    const capture = () => {
      const mem = memorySnapshot();
      this.#samples.push({
        elapsedMs: nowMs() - this.#startedAt,
        rssMiB: mem.rssMiB,
        heapUsedMiB: mem.heapUsedMiB,
        externalMiB: mem.externalMiB,
      });
    };
    capture();
    this.#timer = setInterval(capture, this.#intervalMs);
    if (typeof this.#timer.unref === 'function') this.#timer.unref();
    return this;
  }

  stop() {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = undefined;
    return this.#samples;
  }

  get samples() {
    return this.#samples;
  }
}

/**
 * Force a full GC when the runtime exposes global.gc (bun --smol / node
 * --expose-gc). Returns whether a GC was actually triggered so callers can
 * flag memory results as "gc-assisted" vs "best-effort".
 * @returns {boolean}
 */
export function forceGc() {
  if (typeof globalThis.gc === 'function') {
    globalThis.gc();
    return true;
  }
  if (typeof Bun !== 'undefined' && typeof Bun.gc === 'function') {
    Bun.gc(true);
    return true;
  }
  return false;
}

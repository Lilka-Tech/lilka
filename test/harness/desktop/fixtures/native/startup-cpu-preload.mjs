/** Measurement-only Bun preload. No model/network hooks. Its overhead invalidates timing comparisons. */
import { lstatSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
export function installStartupCpuProbe({
  directory,
  nonce,
  maxSamples = 262144,
  performanceObject = globalThis.performance,
  cpuUsage = process.cpuUsage.bind(process),
  pid = process.pid,
} = {}) {
  if (
    typeof directory !== 'string' ||
    !path.isAbsolute(directory) ||
    typeof nonce !== 'string' ||
    !/^[a-f0-9]{48}$/.test(nonce) ||
    !Number.isSafeInteger(maxSamples) ||
    maxSamples < 4 ||
    maxSamples > 262144
  )
    throw Error('STARTUP_CPU_PROBE_CONFIG');
  const base = realpathSync(directory);
  if (lstatSync(directory).isSymbolicLink() || !lstatSync(base).isDirectory()) throw Error('STARTUP_CPU_PROBE_DIRECTORY');
  const marker = JSON.parse(readFileSync(path.join(base, 'capability.json'), 'utf8'));
  if (marker.kind !== 'sc01-cpu-preload-v1' || marker.nonce !== nonce) throw Error('STARTUP_CPU_PROBE_CAPABILITY');
  const original = performanceObject.now,
    rows = [];
  let saturated = false,
    failed = false,
    closed = false;
  const wrapped = () => {
    const value = original.call(performanceObject);
    if (!closed) {
      if (rows.length >= maxSamples) saturated = true;
      else {
        try {
          const c = cpuUsage();
          if (!Number.isFinite(value) || !Number.isSafeInteger(c.user) || !Number.isSafeInteger(c.system)) throw Error('CPU_INVALID');
          rows.push([value, c.user, c.system]);
        } catch {
          failed = true;
        }
      }
    }
    return value;
  };
  Object.defineProperty(performanceObject, 'now', { value: wrapped, configurable: true, writable: true });
  const flush = () => {
    const payload = JSON.stringify({
      version: 1,
      kind: 'sc01-cpu-preload-v1',
      nonce,
      pid,
      clockDomain: 'process-performance-now',
      units: 'cpu-microseconds',
      measurementOnly: true,
      saturated,
      failed,
      closed,
      samples: rows,
    });
    if (Buffer.byteLength(payload) > 32 * 1024 * 1024) throw Error('STARTUP_CPU_PROBE_OUTPUT_BOUND');
    const file = path.join(base, `${pid}.json`),
      temp = file + '.tmp';
    writeFileSync(temp, payload, { mode: 0o600 });
    renameSync(temp, file);
  };
  const timer = setInterval(() => {
    try {
      flush();
    } catch {
      failed = true;
    }
  }, 1000);
  timer.unref();
  return {
    flush,
    close() {
      closed = true;
      clearInterval(timer);
      flush();
      if (performanceObject.now === wrapped) Object.defineProperty(performanceObject, 'now', { value: original, configurable: true, writable: true });
    },
    snapshot: () => ({ pid, samples: rows.length, saturated, failed }),
  };
}
if (process.env.LILKA_STARTUP_CPU_DIRECTORY) {
  const probe = installStartupCpuProbe({ directory: process.env.LILKA_STARTUP_CPU_DIRECTORY, nonce: process.env.LILKA_STARTUP_CPU_NONCE });
  process.once('beforeExit', () => probe.close());
}

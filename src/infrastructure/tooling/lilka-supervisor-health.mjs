import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** Shared health-probe policy for dev supervisor and desktop runtime monitors. */

export const DEFAULT_HEALTH_INTERVAL_MS = 2_000;
export const DEFAULT_HEALTH_TIMEOUT_MS = 5_000;
export const DEFAULT_HEALTH_FAILURE_LIMIT = 10;
export const DEFAULT_ACTIVE_GENERATION_FAILURE_LIMIT = 45;
export const DEFAULT_SIGTERM_GRACE_MS = 8_000;
export const DEFAULT_ACTIVE_GENERATION_GRACE_MS = 120_000;

export function parseHealthProbeBody(body) {
  if (!body) return { activeGenerations: 0, eventLoopLagMs: 0 };
  try {
    const parsed = JSON.parse(body);
    const activeGenerations = Number(parsed?.liveness?.activeGenerations ?? 0);
    const eventLoopLagMs = Number(parsed?.liveness?.eventLoopLagMs ?? 0);
    return {
      activeGenerations: Number.isFinite(activeGenerations) && activeGenerations > 0 ? activeGenerations : 0,
      eventLoopLagMs: Number.isFinite(eventLoopLagMs) && eventLoopLagMs > 0 ? eventLoopLagMs : 0,
    };
  } catch {
    return { activeGenerations: 0, eventLoopLagMs: 0 };
  }
}

export function resolveHealthFailureLimit(activeGenerations, options = {}) {
  const baseLimit = options.baseLimit ?? DEFAULT_HEALTH_FAILURE_LIMIT;
  const activeLimit = options.activeGenerationLimit ?? DEFAULT_ACTIVE_GENERATION_FAILURE_LIMIT;
  return activeGenerations > 0 ? activeLimit : baseLimit;
}

export function shouldRestartAfterHealthFailures(failedChecks, activeGenerations, options = {}) {
  if (!Number.isFinite(failedChecks) || failedChecks <= 0) return false;
  return failedChecks >= resolveHealthFailureLimit(activeGenerations, options);
}

export function shouldApplyActiveGenerationGrace(lastActiveGenerations, lastHealthyAt, now = Date.now()) {
  if (!lastActiveGenerations || lastActiveGenerations <= 0) return false;
  if (!lastHealthyAt) return false;
  return now - lastHealthyAt <= DEFAULT_ACTIVE_GENERATION_GRACE_MS;
}

export function resolveRuntimeHeartbeatPath(env = process.env, home = homedir()) {
  if (env.LILKA_RUNTIME_HEARTBEAT_FILE?.trim()) return env.LILKA_RUNTIME_HEARTBEAT_FILE.trim();
  if (env.LILKA_DATABASE_PATH) return join(dirname(env.LILKA_DATABASE_PATH), 'runtime-heartbeat.json');
  const unifiedRoot = join(home, '.config', 'lilkatech', 'lilka');
  const legacyRoot = join(home, '.lilka');
  if (existsSync(unifiedRoot)) return join(unifiedRoot, 'runtime-heartbeat.json');
  if (existsSync(legacyRoot)) return join(legacyRoot, 'runtime-heartbeat.json');
  return join(unifiedRoot, 'runtime-heartbeat.json');
}

export function readGenerationHeartbeatFromDisk(now = Date.now()) {
  try {
    const raw = readFileSync(resolveRuntimeHeartbeatPath(), 'utf8');
    const parsed = JSON.parse(raw);
    const updatedAt = Number(parsed?.updatedAt ?? 0);
    const activeGenerations = Number(parsed?.activeGenerations ?? 0);
    if (!Number.isFinite(updatedAt) || now - updatedAt > DEFAULT_ACTIVE_GENERATION_GRACE_MS) return 0;
    return Number.isFinite(activeGenerations) && activeGenerations > 0 ? activeGenerations : 0;
  } catch {
    return 0;
  }
}

export function resolveActiveGenerationContext({ lastActiveGenerations, lastHealthyAt, probeOk, now = Date.now() }) {
  const fromHealth = shouldApplyActiveGenerationGrace(lastActiveGenerations, lastHealthyAt, now) ? lastActiveGenerations : 0;
  if (probeOk) return fromHealth;
  return Math.max(fromHealth, readGenerationHeartbeatFromDisk(now));
}

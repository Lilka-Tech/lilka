import {
  DEFAULT_ACTIVE_GENERATION_FAILURE_LIMIT,
  DEFAULT_HEALTH_FAILURE_LIMIT,
  DEFAULT_HEALTH_INTERVAL_MS,
  DEFAULT_HEALTH_TIMEOUT_MS,
  DEFAULT_SIGTERM_GRACE_MS,
  resolveActiveGenerationContext,
  resolveHealthFailureLimit,
  shouldRestartAfterHealthFailures,
} from '../../src/infrastructure/tooling/lilka-supervisor-health.mjs';

export function createSupervisorMonitorState(options = {}) {
  return {
    ready: false,
    startedAt: Date.now(),
    failedHealthChecks: 0,
    terminating: false,
    lastActiveGenerations: 0,
    lastHealthyAt: 0,
    restartCount: 0,
    healthIntervalMs: options.healthIntervalMs ?? DEFAULT_HEALTH_INTERVAL_MS,
    healthFailureLimit: options.healthFailureLimit ?? DEFAULT_HEALTH_FAILURE_LIMIT,
    activeGenerationFailureLimit: options.activeGenerationFailureLimit ?? DEFAULT_ACTIVE_GENERATION_FAILURE_LIMIT,
    sigtermGraceMs: options.sigtermGraceMs ?? DEFAULT_SIGTERM_GRACE_MS,
    healthTimeoutMs: options.healthTimeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS,
    startupTimeoutMs: options.startupTimeoutMs ?? 60_000,
    childExitCode: null,
  };
}

export function runSupervisorMonitorTick(state, probe) {
  if (probe.ok) {
    state.ready = true;
    state.failedHealthChecks = 0;
    state.restartCount = 0;
    state.lastHealthyAt = Date.now();
    state.lastActiveGenerations = probe.activeGenerations;
  } else if (state.ready) {
    state.failedHealthChecks += 1;
  } else if (Date.now() - state.startedAt >= state.startupTimeoutMs) {
    state.failedHealthChecks = state.healthFailureLimit;
  }

  const activeGenerations = resolveActiveGenerationContext({
    lastActiveGenerations: state.lastActiveGenerations,
    lastHealthyAt: state.lastHealthyAt,
    probeOk: probe.ok,
  });

  const failureLimit = resolveHealthFailureLimit(activeGenerations, {
    baseLimit: state.healthFailureLimit,
    activeGenerationLimit: state.activeGenerationFailureLimit,
  });

  const shouldRestart =
    !state.terminating &&
    state.childExitCode === null &&
    shouldRestartAfterHealthFailures(state.failedHealthChecks, activeGenerations, {
      baseLimit: state.healthFailureLimit,
      activeGenerationLimit: state.activeGenerationFailureLimit,
    });

  return {
    shouldRestart,
    activeGenerations,
    failureLimit,
    failedHealthChecks: state.failedHealthChecks,
  };
}

export function markSupervisorRestarting(state) {
  state.terminating = true;
}

export function completeSupervisorRestart(state) {
  state.terminating = false;
  state.failedHealthChecks = 0;
}

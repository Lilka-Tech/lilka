import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { get } from 'node:http';
import {
  DEFAULT_ACTIVE_GENERATION_FAILURE_LIMIT,
  DEFAULT_HEALTH_FAILURE_LIMIT,
  DEFAULT_HEALTH_INTERVAL_MS,
  DEFAULT_HEALTH_TIMEOUT_MS,
  DEFAULT_SIGTERM_GRACE_MS,
  parseHealthProbeBody,
} from '../../src/infrastructure/tooling/lilka-supervisor-health.mjs';
import { completeSupervisorRestart, createSupervisorMonitorState, markSupervisorRestarting, runSupervisorMonitorTick } from './supervisor-monitor.mjs';

const separator = process.argv.indexOf('--');
const commandOffset = separator >= 0 ? separator + 1 : 2;
const command = process.argv[commandOffset];
const requestedArgs = process.argv.slice(commandOffset + 1);
// Bun's in-process watch reloads retain import descriptors on large servers.
// Restart a fresh child instead so each reload releases all runtime resources.
const watchSources = requestedArgs.includes('--watch');
const args = requestedArgs.filter((arg) => arg !== '--watch');
if (!command) throw new Error('Usage: bun supervise-lilka-server.mjs -- <command> [args...]');

const healthUrl = process.env.LILKA_SUPERVISOR_HEALTH_URL ?? 'http://127.0.0.1:3000/health';
const startupTimeoutMs = Number(process.env.LILKA_SUPERVISOR_STARTUP_TIMEOUT_MS ?? 60_000);
const healthIntervalMs = Number(process.env.LILKA_SUPERVISOR_HEALTH_INTERVAL_MS ?? DEFAULT_HEALTH_INTERVAL_MS);
const healthTimeoutMs = Number(process.env.LILKA_SUPERVISOR_HEALTH_TIMEOUT_MS ?? DEFAULT_HEALTH_TIMEOUT_MS);
const healthFailureLimit = Number(process.env.LILKA_SUPERVISOR_HEALTH_FAILURE_LIMIT ?? DEFAULT_HEALTH_FAILURE_LIMIT);
const activeGenerationFailureLimit = Number(process.env.LILKA_SUPERVISOR_ACTIVE_GENERATION_FAILURE_LIMIT ?? DEFAULT_ACTIVE_GENERATION_FAILURE_LIMIT);
const sigtermGraceMs = Number(process.env.LILKA_SUPERVISOR_SIGTERM_GRACE_MS ?? DEFAULT_SIGTERM_GRACE_MS);

let child;
let stopping = false;
const monitorState = createSupervisorMonitorState({
  healthIntervalMs,
  healthFailureLimit,
  activeGenerationFailureLimit,
  sigtermGraceMs,
  healthTimeoutMs,
  startupTimeoutMs,
});

function stopChild(signal = 'SIGTERM') {
  if (!child?.pid || child.exitCode !== null) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
}

function launch() {
  monitorState.ready = false;
  monitorState.startedAt = Date.now();
  monitorState.failedHealthChecks = 0;
  monitorState.terminating = false;
  monitorState.lastActiveGenerations = 0;
  monitorState.lastHealthyAt = 0;
  monitorState.childExitCode = null;
  child = spawn(command, args, {
    detached: process.platform !== 'win32',
    env: process.env,
    stdio: 'inherit',
  });
  child.once('exit', (code, signal) => {
    monitorState.childExitCode = code;
    completeSupervisorRestart(monitorState);
    if (stopping) process.exit(code ?? 0);
    console.error(`[lilka-supervisor] backend exited code=${code ?? 'null'} signal=${signal ?? 'null'}; restarting`);
    setTimeout(launch, Math.min(30_000, 500 * 2 ** Math.min(monitorState.restartCount++, 6)));
  });
}

function probeHealth() {
  return new Promise((resolve) => {
    const request = get(healthUrl, { headers: { 'x-lilka-health-probe': 'supervisor' } }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        body += chunk;
      });
      response.once('end', () => {
        const ok = (response.statusCode ?? 500) < 400;
        resolve({ ok, ...parseHealthProbeBody(body) });
      });
    });
    request.setTimeout(healthTimeoutMs, () => {
      request.destroy();
      resolve({ ok: false, activeGenerations: 0, eventLoopLagMs: 0 });
    });
    request.once('error', () => resolve({ ok: false, activeGenerations: 0, eventLoopLagMs: 0 }));
  });
}

function restartChild(reason, activeGenerations, failureLimit) {
  if (monitorState.terminating || !child?.pid || child.exitCode !== null) return;
  markSupervisorRestarting(monitorState);
  console.error(
    `[lilka-supervisor] ${reason} (failedHealthChecks=${monitorState.failedHealthChecks}, activeGenerations=${activeGenerations}, failureLimit=${failureLimit}, eventLoopGrace=${activeGenerations > 0})`,
  );
  const restartingChild = child;
  stopChild('SIGTERM');
  setTimeout(() => {
    if (child === restartingChild && child?.exitCode === null) stopChild('SIGKILL');
    completeSupervisorRestart(monitorState);
  }, sigtermGraceMs).unref();
}

async function monitor() {
  if (stopping) return;
  const probe = await probeHealth();
  const tick = runSupervisorMonitorTick(monitorState, probe);
  if (tick.shouldRestart) {
    restartChild(
      `backend unresponsive after ${tick.failedHealthChecks}/${tick.failureLimit} health checks; restarting`,
      tick.activeGenerations,
      tick.failureLimit,
    );
  }
  setTimeout(() => void monitor(), healthIntervalMs);
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    stopping = true;
    stopChild(signal);
    setTimeout(() => process.exit(0), 5_000).unref();
  });
}

if (watchSources) {
  let sourceChangeTimer;
  for (const root of ['src/server', 'src/infrastructure/env']) {
    const watcher = watch(root, { recursive: true }, () => {
      clearTimeout(sourceChangeTimer);
      sourceChangeTimer = setTimeout(() => {
        if (!stopping) restartChild('source changed; restarting fresh runtime', 0, healthFailureLimit);
      }, 400);
    });
    watcher.on('error', (error) => console.error(`[lilka-supervisor] source watch failed: ${error.message}`));
    process.once('exit', () => watcher.close());
  }
}

launch();
void monitor();

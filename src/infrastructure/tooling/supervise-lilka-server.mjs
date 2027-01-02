import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { get } from 'node:http';
import { isPidAlive, readJsonFileIfPresent, removeFileIfPresent, resolveDevStackPaths, sendSignalToTarget, writeJsonFileAtomic } from './dev-stack-manager.mjs';
import {
  DEFAULT_ACTIVE_GENERATION_FAILURE_LIMIT,
  DEFAULT_HEALTH_FAILURE_LIMIT,
  DEFAULT_HEALTH_INTERVAL_MS,
  DEFAULT_HEALTH_TIMEOUT_MS,
  DEFAULT_SIGTERM_GRACE_MS,
  parseHealthProbeBody,
} from './lilka-supervisor-health.mjs';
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
const maxStartupFailures = Number(process.env.LILKA_SUPERVISOR_MAX_STARTUP_FAILURES ?? 2);
const initialPpid = process.ppid;
const ownerPid = Number(process.env.LILKA_DEV_OWNER_PID ?? 0);
const trackChildState = Boolean(process.env.LILKA_DATA_DIR);
const stackPaths = trackChildState ? resolveDevStackPaths(process.env, process.cwd()) : null;
const windows = process.platform === 'win32';

let child;
let stopping = false;
let consecutiveStartupFailures = 0;
let reloadRequested = false;
const watchers = [];
let parentWatchTimer;
const monitorState = createSupervisorMonitorState({
  healthIntervalMs,
  healthFailureLimit,
  activeGenerationFailureLimit,
  sigtermGraceMs,
  healthTimeoutMs,
  startupTimeoutMs,
});

function writeChildState(activeChild) {
  if (!stackPaths || !activeChild?.pid) return;
  writeJsonFileAtomic(stackPaths.supervisorChildFile, {
    repoRoot: stackPaths.repoRoot,
    pid: activeChild.pid,
    pgid: windows ? undefined : activeChild.pid,
    supervisorPid: process.pid,
    ownerPid: ownerPid > 1 ? ownerPid : undefined,
    command: `${command} ${args.join(' ')}`,
    startedAt: new Date().toISOString(),
  });
}

function clearChildState(exitedPid) {
  if (!stackPaths) return;
  const current = readJsonFileIfPresent(stackPaths.supervisorChildFile);
  if (!current || current.supervisorPid === process.pid || current.pid === exitedPid) {
    removeFileIfPresent(stackPaths.supervisorChildFile);
  }
}

function stopChild(signal = 'SIGTERM', targetChild = child) {
  if (!targetChild?.pid || targetChild.exitCode !== null) return;
  sendSignalToTarget({ pid: targetChild.pid, pgid: windows ? undefined : targetChild.pid }, signal);
}

function shutdown(signal = 'SIGTERM', exitCode = 0) {
  if (stopping) return;
  stopping = true;
  if (parentWatchTimer) clearInterval(parentWatchTimer);
  for (const watcher of watchers) {
    try {
      watcher.close();
    } catch {}
  }
  const activeChild = child;
  if (!activeChild?.pid || activeChild.exitCode !== null) {
    clearChildState(activeChild?.pid);
    process.exit(exitCode);
  }

  let finished = false;
  const finalize = () => {
    if (finished) return;
    finished = true;
    clearChildState(activeChild.pid);
    process.exit(exitCode);
  };

  activeChild.once('exit', finalize);
  stopChild(signal, activeChild);

  const graceMs = Math.min(sigtermGraceMs, 2_500);
  const killTimer = setTimeout(() => {
    if (activeChild.exitCode === null) stopChild('SIGKILL', activeChild);
    const afterKillTimer = setTimeout(finalize, 1_000);
    afterKillTimer.unref();
  }, graceMs);
  killTimer.unref();
}

function launch() {
  monitorState.ready = false;
  monitorState.startedAt = Date.now();
  monitorState.failedHealthChecks = 0;
  monitorState.terminating = false;
  monitorState.lastActiveGenerations = 0;
  monitorState.lastHealthyAt = 0;
  monitorState.childExitCode = null;
  reloadRequested = false;
  child = spawn(command, args, {
    detached: !windows,
    env: process.env,
    stdio: 'inherit',
  });
  writeChildState(child);
  const launchedChild = child;
  child.once('exit', (code, signal) => {
    clearChildState(launchedChild.pid);
    const wasReady = monitorState.ready;
    const wasReload = reloadRequested;
    monitorState.childExitCode = code;
    completeSupervisorRestart(monitorState);
    if (stopping) return;
    if (wasReady || wasReload) {
      consecutiveStartupFailures = 0;
    } else {
      consecutiveStartupFailures += 1;
      if (consecutiveStartupFailures >= maxStartupFailures) {
        console.error(
          `[lilka-supervisor] backend failed to become ready after ${consecutiveStartupFailures} attempts (code=${code ?? 'null'} signal=${signal ?? 'null'}); exiting`,
        );
        process.exit(code ?? 1);
      }
    }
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
  stopChild('SIGTERM', restartingChild);
  setTimeout(() => {
    if (child === restartingChild && child?.exitCode === null) stopChild('SIGKILL', restartingChild);
    completeSupervisorRestart(monitorState);
  }, sigtermGraceMs).unref();
}

async function monitor() {
  if (stopping) return;
  const probe = await probeHealth();
  const tick = runSupervisorMonitorTick(monitorState, probe);
  if (tick.shouldRestart && !stopping) {
    restartChild(
      `backend unresponsive after ${tick.failedHealthChecks}/${tick.failureLimit} health checks; restarting`,
      tick.activeGenerations,
      tick.failureLimit,
    );
  }
  setTimeout(() => void monitor(), healthIntervalMs);
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, () => shutdown(signal, 0));
}

if (process.env.LILKA_SUPERVISOR_DISABLE_PARENT_WATCH !== 'true') {
  parentWatchTimer = setInterval(() => {
    if (stopping) return;
    const parentDied = initialPpid > 1 && (process.ppid !== initialPpid || !isPidAlive(initialPpid));
    const ownerDied = ownerPid > 1 && !isPidAlive(ownerPid);
    if (parentDied || ownerDied) {
      console.error('[lilka-supervisor] parent or owner process exited unexpectedly; stopping backend');
      shutdown('SIGTERM', 1);
    }
  }, 500);
  parentWatchTimer.unref();
}

if (watchSources) {
  let sourceChangeTimer;
  for (const root of ['src/server', 'src/infrastructure/env']) {
    const watcher = watch(root, { recursive: true }, (_eventType, filename) => {
      if (typeof filename === 'string' && /(^|[\\/])(node_modules|dist|dist-coding-agents)([\\/]|$)/.test(filename)) return;
      clearTimeout(sourceChangeTimer);
      sourceChangeTimer = setTimeout(() => {
        if (!stopping) {
          reloadRequested = true;
          restartChild('source changed; restarting fresh runtime', 0, healthFailureLimit);
        }
      }, 400);
    });
    watcher.on('error', (error) => console.error(`[lilka-supervisor] source watch failed: ${error.message}`));
    watchers.push(watcher);
    process.once('exit', () => watcher.close());
  }
}

launch();
void monitor();

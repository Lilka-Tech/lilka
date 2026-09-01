import { spawn } from 'node:child_process';
import { get } from 'node:http';

const separator = process.argv.indexOf('--');
const commandOffset = separator >= 0 ? separator + 1 : 2;
const command = process.argv[commandOffset];
const args = process.argv.slice(commandOffset + 1);
if (!command) throw new Error('Usage: bun supervise-lilka-server.mjs -- <command> [args...]');

const healthUrl = process.env.LILKA_SUPERVISOR_HEALTH_URL ?? 'http://127.0.0.1:3000/health';
const startupTimeoutMs = Number(process.env.LILKA_SUPERVISOR_STARTUP_TIMEOUT_MS ?? 60_000);
const healthIntervalMs = Number(process.env.LILKA_SUPERVISOR_HEALTH_INTERVAL_MS ?? 2_000);
const healthFailureLimit = Number(process.env.LILKA_SUPERVISOR_HEALTH_FAILURE_LIMIT ?? 3);

let child;
let stopping = false;
let ready = false;
let startedAt = 0;
let failedHealthChecks = 0;
let restartCount = 0;

function stopChild(signal = 'SIGTERM') {
  if (!child?.pid || child.exitCode !== null) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
}

function launch() {
  ready = false;
  startedAt = Date.now();
  failedHealthChecks = 0;
  child = spawn(command, args, {
    detached: process.platform !== 'win32',
    env: process.env,
    stdio: 'inherit',
  });
  child.once('exit', (code, signal) => {
    if (stopping) process.exit(code ?? 0);
    console.error(`[lilka-supervisor] backend exited code=${code ?? 'null'} signal=${signal ?? 'null'}; restarting`);
    setTimeout(launch, Math.min(30_000, 500 * 2 ** Math.min(restartCount++, 6)));
  });
}

function isHealthy() {
  return new Promise((resolve) => {
    const request = get(healthUrl, { headers: { 'x-lilka-health-probe': 'supervisor' } }, (response) => {
      response.resume();
      response.once('end', () => resolve((response.statusCode ?? 500) < 400));
    });
    request.setTimeout(1_000, () => {
      request.destroy();
      resolve(false);
    });
    request.once('error', () => resolve(false));
  });
}

async function monitor() {
  if (stopping) return;
  const healthy = await isHealthy();
  if (healthy) {
    ready = true;
    failedHealthChecks = 0;
    restartCount = 0;
  } else if (ready) {
    failedHealthChecks += 1;
  } else if (Date.now() - startedAt >= startupTimeoutMs) {
    failedHealthChecks = healthFailureLimit;
  }

  if (failedHealthChecks >= healthFailureLimit && child?.exitCode === null) {
    console.error(`[lilka-supervisor] backend unresponsive after ${failedHealthChecks} health checks; restarting`);
    stopChild('SIGKILL');
    failedHealthChecks = 0;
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

launch();
void monitor();

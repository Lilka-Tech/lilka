import { execFileSync, spawn } from 'node:child_process';
import { basename } from 'node:path';
import { createTestRuntimeEnvironment } from './lib/test-runtime-environment.mjs';

const args = process.argv.slice(2);
if (args[0] === '--') args.shift();

if (args.length === 0) {
  console.error('Usage: bun run test:bounded -- <command> [args...]');
  process.exit(2);
}

const timeoutMs = Number.parseInt(process.env.LILKA_TEST_TIMEOUT_MS ?? '600000', 10);
const maxRssMiB = Number.parseInt(process.env.LILKA_TEST_MAX_RSS_MIB ?? '2048', 10);
const maxProcesses = Number.parseInt(process.env.LILKA_TEST_MAX_PROCESSES ?? '32', 10);
const pollMs = Number.parseInt(process.env.LILKA_TEST_WATCHDOG_POLL_MS ?? '1000', 10);

if (![timeoutMs, maxRssMiB, maxProcesses, pollMs].every((value) => Number.isFinite(value) && value > 0)) {
  console.error('LILKA_TEST_TIMEOUT_MS, LILKA_TEST_MAX_RSS_MIB, LILKA_TEST_MAX_PROCESSES and LILKA_TEST_WATCHDOG_POLL_MS must be positive integers.');
  process.exit(2);
}

const [command, ...commandArgs] = args;
// Both manifest runners enter here. Generic bounded builds/smokes retain their
// explicit environment; Bun test workers always receive private writable state.
const runtime = /^bun(?:\.exe)?$/.test(basename(command)) && commandArgs.includes('test') ? createTestRuntimeEnvironment() : undefined;
if (runtime) process.once('exit', () => runtime.cleanup());
const child = spawn(command, commandArgs, {
  detached: process.platform !== 'win32',
  stdio: 'inherit',
  env: runtime?.env ?? process.env,
});

let stopping = false;
let timeoutHandle;
let monitorHandle;

function processGroupResources(processGroupId) {
  try {
    const output = execFileSync('ps', ['-axo', 'pgid=,rss='], {
      encoding: 'utf8',
    });
    return output.split('\n').reduce(
      (resources, line) => {
        const [pgid, rss] = line.trim().split(/\s+/).map(Number);
        if (pgid === processGroupId && Number.isFinite(rss)) {
          resources.rssKiB += rss;
          resources.processCount += 1;
        }
        return resources;
      },
      { rssKiB: 0, processCount: 0 },
    );
  } catch {
    return { rssKiB: 0, processCount: 0 };
  }
}

function signalProcessGroup(signal) {
  if (!child.pid) return;
  try {
    if (process.platform === 'win32') child.kill(signal);
    else process.kill(-child.pid, signal);
  } catch (error) {
    if (error?.code !== 'ESRCH') console.error(`[bounded] unable to send ${signal}: ${error}`);
  }
}

function stop(reason, exitCode) {
  if (stopping) return;
  stopping = true;
  console.error(`[bounded] ${reason}; terminating process group ${child.pid ?? 'unknown'}`);
  signalProcessGroup('SIGTERM');
  setTimeout(() => signalProcessGroup('SIGKILL'), 3_000).unref();
  process.exitCode = exitCode;
}

timeoutHandle = setTimeout(() => stop(`timeout after ${timeoutMs} ms`, 124), timeoutMs);
monitorHandle = setInterval(() => {
  if (!child.pid || process.platform === 'win32') return;
  const { rssKiB, processCount } = processGroupResources(child.pid);
  if (rssKiB > maxRssMiB * 1024) stop(`RSS limit exceeded: ${(rssKiB / 1024).toFixed(1)} MiB > ${maxRssMiB} MiB`, 137);
  else if (processCount > maxProcesses) stop(`process limit exceeded: ${processCount} > ${maxProcesses}`, 138);
}, pollMs);

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    signalProcessGroup(signal);
    process.exitCode = 128 + (signal === 'SIGINT' ? 2 : signal === 'SIGTERM' ? 15 : 1);
  });
}

child.on('error', (error) => {
  clearTimeout(timeoutHandle);
  clearInterval(monitorHandle);
  console.error(`[bounded] failed to start ${command}: ${error.message}`);
  process.exitCode = 127;
});

child.on('exit', (code, signal) => {
  clearTimeout(timeoutHandle);
  clearInterval(monitorHandle);
  if (!stopping) process.exitCode = code ?? (signal ? 1 : 0);
});

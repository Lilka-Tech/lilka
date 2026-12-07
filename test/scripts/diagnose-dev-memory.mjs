import { execFileSync, spawn } from 'node:child_process';
import { connect } from 'node:net';

const settleMs = Number(process.env.LILKA_DEV_DIAGNOSTIC_SETTLE_MS ?? 15_000);
const timeoutMs = Number(process.env.LILKA_DEV_DIAGNOSTIC_TIMEOUT_MS ?? 120_000);
const firstUseCommand = process.env.LILKA_DEV_DIAGNOSTIC_FIRST_USE_COMMAND?.trim();
const firstUseSettleMs = Number(process.env.LILKA_DEV_DIAGNOSTIC_FIRST_USE_SETTLE_MS ?? 3_000);
const startedAt = Date.now();
let outputBytes = 0;
let outputLines = 0;
let buffered = '';
let peakMiB = 0;
let readyAt;
let stopping = false;

const child = spawn('bun', ['run', 'start:dev'], {
  cwd: process.cwd(),
  detached: process.platform !== 'win32',
  env: process.env,
  stdio: ['ignore', 'pipe', 'pipe'],
});

function consume(chunk) {
  outputBytes += chunk.length;
  const text = chunk.toString();
  buffered += text;
  if (
    !readyAt &&
    buffered.includes('[wait-for-dev-server] lilka server ready') &&
    buffered.includes('[wait-for-dev-server] remote API ready') &&
    buffered.includes('VITE v') &&
    buffered.includes('ready in')
  ) {
    readyAt = Date.now();
  }
  outputLines += text.split('\n').length - 1;
  process.stdout.write(text);
}

child.stdout.on('data', consume);
child.stderr.on('data', consume);

function groupProcesses() {
  if (!child.pid || process.platform === 'win32') return [];
  const output = execFileSync('ps', ['-axo', 'pid=,pgid=,rss=,command='], {
    encoding: 'utf8',
  });
  return output
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/))
    .filter((match) => match && Number(match[2]) === child.pid)
    .map((match) => ({
      pid: Number(match[1]),
      rssMiB: Number(match[3]) / 1024,
      command: match[4],
    }));
}

function component(command) {
  if (command.includes('node_modules/.bin/concurrently') || command.includes('bun run start:dev')) return 'orchestration';
  if (command.includes('src/server/lilka/main.ts')) return 'lilka-server';
  if (command.includes('src/server/api/main.ts')) return 'api-server';
  if (command.includes('src/server/apps/coding-agents/main.ts')) return 'coding-agents-api';
  if (command.includes('node_modules/.bin/vite')) return 'vite';
  if (command.includes('Electron Helper (Renderer)')) return 'electron-renderer';
  if (command.includes('--type=gpu-process')) return 'electron-gpu';
  if (command.includes('--type=utility')) return 'electron-utility';
  if (command.includes('dist-electron/main.js')) return 'electron-main';
  return 'orchestration';
}

function physicalFootprintMiB(pid, rssMiB) {
  if (process.platform !== 'darwin') return rssMiB;
  try {
    const output = execFileSync('vmmap', ['-summary', String(pid)], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const match = output.match(/Physical footprint:\s+([\d.]+)([KMG])/);
    if (!match) return rssMiB;
    const value = Number(match[1]);
    return match[2] === 'G' ? value * 1024 : match[2] === 'K' ? value / 1024 : value;
  } catch {
    return rssMiB;
  }
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = connect({ host: port === 5173 ? 'localhost' : '127.0.0.1', port }, () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
    socket.setTimeout(500, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

function terminate() {
  if (stopping || !child.pid) return;
  stopping = true;
  try {
    if (process.platform === 'win32') child.kill('SIGTERM');
    else process.kill(-child.pid, 'SIGTERM');
  } catch {}
  setTimeout(() => {
    try {
      if (process.platform === 'win32') child.kill('SIGKILL');
      else process.kill(-child.pid, 'SIGKILL');
    } catch {}
  }, 3_000).unref();
}

function snapshot() {
  const processes = groupProcesses();
  const components = processes.map((process) => ({
    component: component(process.command),
    pid: process.pid,
    rssMiB: Number(process.rssMiB.toFixed(1)),
    footprintMiB: Number(physicalFootprintMiB(process.pid, process.rssMiB).toFixed(1)),
  }));
  return {
    estimatedResidentMiB: Number(components.reduce((sum, process) => sum + Math.min(process.footprintMiB, process.rssMiB), 0).toFixed(1)),
    components,
  };
}

function runFirstUseCommand(command) {
  return new Promise((resolve) => {
    const trigger = spawn(process.env.SHELL || '/bin/sh', ['-lc', command], {
      cwd: process.cwd(),
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    trigger.stdout.on('data', (chunk) => (output += chunk));
    trigger.stderr.on('data', (chunk) => (output += chunk));
    trigger.once('error', (error) => resolve({ exitCode: null, error: error.message, output }));
    trigger.once('exit', (exitCode) => resolve({ exitCode, output }));
  });
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, terminate);

const deadline = startedAt + timeoutMs;
while (Date.now() < deadline) {
  const processes = groupProcesses();
  const rssMiB = processes.reduce((sum, process) => sum + process.rssMiB, 0);
  peakMiB = Math.max(peakMiB, rssMiB);
  if ((await isPortOpen(3000)) && (await isPortOpen(3001)) && (await isPortOpen(5173))) {
    readyAt ??= Date.now();
    if (Date.now() - readyAt >= settleMs) break;
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}

const beforeFirstUse = snapshot();
let firstUse;
let afterFirstUse;
if (firstUseCommand) {
  firstUse = await runFirstUseCommand(firstUseCommand);
  await new Promise((resolve) => setTimeout(resolve, firstUseSettleMs));
  afterFirstUse = snapshot();
}
terminate();

const report = {
  ready: Boolean(readyAt),
  readinessMs: readyAt ? readyAt - startedAt : null,
  sampledPeakRssMiB: Number(peakMiB.toFixed(1)),
  stableEstimatedResidentMiB: beforeFirstUse.estimatedResidentMiB,
  outputBytes,
  outputLines,
  components: beforeFirstUse.components,
  firstUse: firstUse
    ? {
        exitCode: firstUse.exitCode,
        error: firstUse.error,
        outputBytes: Buffer.byteLength(firstUse.output),
        outputPreview: firstUse.output.slice(0, 500),
        afterEstimatedResidentMiB: afterFirstUse?.estimatedResidentMiB ?? null,
        deltaEstimatedResidentMiB: afterFirstUse ? Number((afterFirstUse.estimatedResidentMiB - beforeFirstUse.estimatedResidentMiB).toFixed(1)) : null,
        components: afterFirstUse?.components ?? [],
      }
    : null,
};
process.stdout.write(`\n[dev-diagnostic] ${JSON.stringify(report, null, 2)}\n`);
if (!readyAt) process.exitCode = 1;

/** Native Windows Job ownership. Provider stdout remains pure ACP; control has its own authenticated named pipe. */
import { type ChildProcess, type SpawnOptions, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import path from 'node:path';

const PREFIX = '\\\\.\\pipe\\lilka-job-';
export const WINDOWS_JOB_PROTOCOL = 1;
type Frame = {
  type: string;
  nonce: string;
  ownerPid: number;
  providerPid: number;
  activeProcesses: number;
  directExited: boolean;
  code: number;
  stage: string;
};
export type WindowsJobLaunch = {
  child: ChildProcess;
  ready: Promise<void>;
  terminate: () => Promise<void>;
  snapshot: () => { providerPid?: number; started: boolean; empty: boolean; ownerPid?: number };
};
function failure(code: string): Error {
  return Object.assign(new Error(code), { code });
}
export function validateWindowsJobFrame(value: unknown, nonce: string, ownerPid: number): Frame {
  if (!value || typeof value !== 'object') throw failure('WINDOWS_JOB_INVALID_FRAME');
  const f = value as Frame;
  if (
    f.nonce !== nonce ||
    f.ownerPid !== ownerPid ||
    !['ready', 'started', 'empty', 'failure'].includes(f.type) ||
    !Number.isSafeInteger(f.providerPid) ||
    f.providerPid < 0 ||
    !Number.isSafeInteger(f.activeProcesses) ||
    f.activeProcesses < 0 ||
    !Number.isSafeInteger(f.code) ||
    f.code < 0 ||
    typeof f.directExited !== 'boolean' ||
    typeof f.stage !== 'string' ||
    f.stage.length > 64
  )
    throw failure('WINDOWS_JOB_INVALID_FRAME');
  if (
    (f.type === 'ready' && f.stage !== 'assigned-suspended') ||
    (f.type === 'started' && f.stage !== 'resumed') ||
    (f.type === 'empty' && f.stage !== 'job-empty')
  )
    throw failure('WINDOWS_JOB_INVALID_STAGE');
  if (f.type === 'empty' && (f.activeProcesses !== 0 || f.directExited !== true)) throw failure('WINDOWS_JOB_EMPTY_NOT_PROVEN');
  if (['ready', 'started'].includes(f.type) && (f.providerPid === 0 || f.activeProcesses !== 1 || f.directExited))
    throw failure('WINDOWS_JOB_READY_NOT_PROVEN');
  return f;
}
export function validateWindowsPeArchitecture(binary: Buffer, arch: string): void {
  const expected = arch === 'x64' ? 0x8664 : arch === 'arm64' ? 0xaa64 : undefined;
  if (!expected || binary.length < 88 || binary[0] !== 77 || binary[1] !== 90) throw failure('WINDOWS_JOB_PE_INVALID');
  const offset = binary.readUInt32LE(0x3c);
  if (offset < 64 || offset > binary.length - 24 || binary.readUInt32LE(offset) !== 0x00004550 || binary.readUInt16LE(offset + 4) !== expected)
    throw failure('WINDOWS_JOB_PE_ARCH_MISMATCH');
}
/** Only a build-produced, hash-matching executable is accepted. No environment override. */
export function verifyWindowsJobBinary(file: string, arch = process.arch): string {
  const stat = lstatSync(file),
    receiptFile = `${file}.json`,
    receiptStat = lstatSync(receiptFile);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.size < 2 ||
    stat.size > 8 * 1024 * 1024 ||
    !receiptStat.isFile() ||
    receiptStat.isSymbolicLink() ||
    receiptStat.size > 4096
  )
    throw failure('WINDOWS_JOB_BINARY_INVALID');
  const binary = readFileSync(file);
  validateWindowsPeArchitecture(binary, arch);
  const receipt = JSON.parse(readFileSync(receiptFile, 'utf8'));
  if (
    binary[0] !== 0x4d ||
    binary[1] !== 0x5a ||
    receipt.protocol !== WINDOWS_JOB_PROTOCOL ||
    receipt.platform !== 'win32' ||
    receipt.arch !== arch ||
    receipt.binarySha256 !== createHash('sha256').update(binary).digest('hex')
  )
    throw failure('WINDOWS_JOB_BINARY_NOT_ATTESTED');
  return realpathSync(file);
}
export function resolveWindowsJobBinary(): string {
  const candidates = [
    path.resolve(path.dirname(process.execPath), '../native/windows-job-launcher.exe'),
    path.resolve(__dirname, '../../../../output/native/windows-job/windows-job-launcher.exe'),
  ];
  const found = candidates.find((file) => existsSync(file));
  if (!found) throw failure('WINDOWS_JOB_NATIVE_HELPER_REQUIRED');
  return verifyWindowsJobBinary(found);
}
/** Exported transport boundary enables deterministic contracts without claiming a Windows native run. */
export function superviseWindowsJob(
  child: ChildProcess,
  pipeName: string,
  nonce: string,
  options: { connector?: (name: string) => Socket; startupMs?: number; exitMs?: number } = {},
): WindowsJobLaunch {
  if (!Number.isSafeInteger(child.pid) || !child.pid || !pipeName.startsWith(PREFIX) || !/^([a-f0-9]{64})$/.test(nonce))
    throw failure('WINDOWS_JOB_OWNER_REQUIRED');
  const startupMs = options.startupMs ?? 10000,
    exitMs = options.exitMs ?? 7000;
  if (![startupMs, exitMs].every((value) => Number.isSafeInteger(value) && value > 0 && value <= 15000)) throw failure('WINDOWS_JOB_DEADLINE_REQUIRED');
  const connector = options.connector ?? ((name) => connect(name));
  let socket: Socket | undefined,
    carry = '',
    providerPid: number | undefined,
    started = false,
    empty = false,
    exited = child.exitCode !== null || child.signalCode !== null,
    terminateRequested = false,
    termination: Promise<void> | undefined;
  let connectionTimer: ReturnType<typeof setTimeout> | undefined,
    readyTimer: ReturnType<typeof setTimeout> | undefined,
    controlFailure: Error | undefined,
    frameCount = 0,
    assigned = false,
    nativeFailure = false;
  let resolveReady!: () => void, rejectReady!: (error: Error) => void;
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  void ready.catch(() => {});
  const waiters = new Set<() => void>();
  const notify = () => {
    for (const wake of [...waiters]) wake();
  };
  const reject = (error: Error) => {
    controlFailure ??= error;
    clearTimeout(readyTimer);
    rejectReady(error);
    notify();
  };
  const killUnverified = () => {
    if (!exited) {
      try {
        child.kill('SIGKILL');
      } catch {}
    }
  };
  const send = (verb: 'START' | 'TERMINATE') => {
    if (socket && !socket.destroyed) socket.write(`${verb} ${nonce}\n`);
  };
  const connection = () => {
    if (exited || empty) return;
    const next = connector(pipeName);
    socket = next;
    next.setEncoding('utf8');
    next.on('data', (data: string | Buffer) => {
      if (socket !== next) return;
      try {
        carry += String(data);
        if (Buffer.byteLength(carry) > 4096) throw failure('WINDOWS_JOB_CONTROL_BUDGET');
        for (;;) {
          const at = carry.indexOf('\n');
          if (at < 0) break;
          const line = carry.slice(0, at);
          carry = carry.slice(at + 1);
          if (++frameCount > 4) throw failure('WINDOWS_JOB_CONTROL_BUDGET');
          const f = validateWindowsJobFrame(JSON.parse(line), nonce, child.pid!);
          if (providerPid !== undefined && f.providerPid !== providerPid) throw failure('WINDOWS_JOB_PROVIDER_ID_CHANGED');
          if (f.type === 'failure') {
            nativeFailure = true;
            reject(failure(`WINDOWS_JOB_NATIVE_FAILURE_${f.code}`));
            continue;
          }
          providerPid = f.providerPid;
          if (f.type === 'ready') {
            if (started || empty || frameCount !== 1) throw failure('WINDOWS_JOB_UNEXPECTED_READY');
            assigned = true;
            send(terminateRequested ? 'TERMINATE' : 'START');
          } else if (f.type === 'started') {
            if (!assigned || started || empty || providerPid === 0) throw failure('WINDOWS_JOB_UNEXPECTED_STARTED');
            started = true;
            clearTimeout(readyTimer);
            resolveReady();
            if (terminateRequested) send('TERMINATE');
          } else {
            if (!assigned && !nativeFailure) throw failure('WINDOWS_JOB_EMPTY_WITHOUT_OWNER');
            empty = true;
            clearTimeout(readyTimer);
            if (!started) rejectReady(failure('WINDOWS_JOB_EXITED_BEFORE_START'));
            notify();
          }
        }
      } catch {
        reject(failure('WINDOWS_JOB_CONTROL_INVALID'));
        next.destroy();
        killUnverified();
      }
    });
    next.on('error', (error: NodeJS.ErrnoException) => {
      if (socket !== next) return;
      if (!started && !providerPid && !exited && ['ENOENT', 'ECONNREFUSED', 'EBUSY'].includes(error.code ?? '')) {
        next.destroy();
        connectionTimer = setTimeout(connection, 50);
        return;
      }
      if (!empty) {
        reject(failure('WINDOWS_JOB_CONTROL_FAILED'));
        killUnverified();
      }
    });
    next.on('close', () => {
      if (socket !== next) return;
      if (started && !empty) {
        reject(failure('WINDOWS_JOB_CONTROL_LOST'));
        killUnverified();
      }
    });
  };
  child.once('exit', () => {
    exited = true;
    clearTimeout(connectionTimer);
    clearTimeout(readyTimer);
    if (!started) rejectReady(failure('WINDOWS_JOB_HELPER_EXITED_BEFORE_START'));
    notify();
  });
  child.once('error', () => {
    exited = true;
    reject(failure('WINDOWS_JOB_HELPER_FAILED'));
    notify();
  });
  readyTimer = setTimeout(() => {
    clearTimeout(connectionTimer);
    reject(failure('WINDOWS_JOB_START_DEADLINE'));
    socket?.destroy();
    killUnverified();
  }, startupMs);
  connection();
  const terminate = (): Promise<void> =>
    (termination ??= (async () => {
      terminateRequested = true;
      if (empty && exited) {
        socket?.destroy();
        clearTimeout(readyTimer);
        return;
      }
      send('TERMINATE');
      await new Promise<void>((resolve, rejectPromise) => {
        const timer = setTimeout(() => {
          waiters.delete(check);
          killUnverified();
          rejectPromise(failure('WINDOWS_JOB_EMPTY_EXIT_NOT_CONFIRMED'));
        }, exitMs);
        const check = () => {
          if (empty && exited) {
            clearTimeout(timer);
            waiters.delete(check);
            socket?.destroy();
            clearTimeout(readyTimer);
            resolve();
          }
        };
        waiters.add(check);
        check();
      });
    })().finally(() => {
      termination = undefined;
    }));
  return { child, ready, terminate, snapshot: () => ({ ownerPid: child.pid, providerPid, started, empty }) };
}
export function spawnWindowsJob(command: string, args: string[], options: SpawnOptions): WindowsJobLaunch {
  if (process.platform !== 'win32') throw failure('WINDOWS_JOB_PLATFORM_REQUIRED');
  if (
    !command ||
    args.length > 128 ||
    [command, ...args].some((arg) => typeof arg !== 'string' || arg.includes('\0')) ||
    [command, ...args].reduce((size, arg) => size + arg.length * 2 + 4, 0) > 32000
  )
    throw failure('WINDOWS_JOB_ARGV_BUDGET');
  const nonce = randomBytes(32).toString('hex'),
    pipeName = PREFIX + nonce;
  const binary = resolveWindowsJobBinary();
  const child = spawn(binary, [pipeName, nonce, String(process.pid), command, ...args], {
    ...options,
    detached: false,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  try {
    return superviseWindowsJob(child, pipeName, nonce);
  } catch (error) {
    try {
      child.kill('SIGKILL');
    } catch {}
    throw error;
  }
}

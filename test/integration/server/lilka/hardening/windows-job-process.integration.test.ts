/** Deterministic transport/build contracts + platform-gated Windows native Job execution test. */
import { expect, test } from 'bun:test';
import { type ChildProcess, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  spawnWindowsJob,
  superviseWindowsJob,
  validateWindowsJobFrame,
  validateWindowsPeArchitecture,
  verifyWindowsJobBinary,
} from '@/server/shared/helpers/windows-job-process';

const nonce = 'a'.repeat(64),
  pipe = '\\\\.\\pipe\\lilka-job-' + nonce;

class SocketFixture extends EventEmitter {
  destroyed = false;
  writes: string[] = [];
  setEncoding() {
    return this;
  }
  write(value: string) {
    this.writes.push(value);
    return true;
  }
  destroy() {
    if (!this.destroyed) {
      this.destroyed = true;
      this.emit('close');
    }
    return this;
  }
}

function fixture({ startupMs = 500, exitMs = 40 } = {}) {
  const child = new EventEmitter() as ChildProcess;
  Object.assign(child, { pid: 4123, exitCode: null, signalCode: null });
  const signals: string[] = [];
  child.kill = ((signal: string) => {
    signals.push(signal);
    return true;
  }) as typeof child.kill;
  const socket = new SocketFixture();
  const launch = superviseWindowsJob(child, pipe, nonce, { connector: () => socket as unknown as Socket, startupMs, exitMs });
  const frame = (type: string, values: Record<string, unknown> = {}) =>
    socket.emit(
      'data',
      JSON.stringify({
        type,
        nonce,
        ownerPid: 4123,
        providerPid: 5001,
        activeProcesses: type === 'empty' ? 0 : 1,
        directExited: type === 'empty',
        code: 0,
        stage: type === 'ready' ? 'assigned-suspended' : type === 'started' ? 'resumed' : 'job-empty',
        ...values,
      }) + '\n',
    );
  const exit = () => {
    child.exitCode = 0;
    child.emit('exit', 0, null);
  };
  return { child, socket, launch, frame, exit, signals };
}

test('job readiness requires ordered suspended-assigned metadata and start acknowledgement; empty plus helper exit are both required', async () => {
  const f = fixture();
  f.frame('ready');
  expect(f.socket.writes).toEqual([`START ${nonce}\n`]);
  f.frame('started');
  await f.launch.ready;
  const pending = f.launch.terminate();
  expect(f.launch.terminate()).toBe(pending);
  expect(f.socket.writes.at(-1)).toBe(`TERMINATE ${nonce}\n`);
  let done = false;
  void pending.then(() => {
    done = true;
  });
  f.frame('empty');
  await Promise.resolve();
  expect(done).toBe(false);
  f.exit();
  await pending;
  expect(f.launch.snapshot()).toMatchObject({ providerPid: 5001, started: true, empty: true });
  expect(f.signals).toEqual([]);
});

test('helper exit or child.kill delivery never proves the job is empty', async () => {
  const f = fixture();
  f.frame('ready');
  f.frame('started');
  await f.launch.ready;
  f.exit();
  await expect(f.launch.terminate()).rejects.toThrow('EMPTY_EXIT_NOT_CONFIRMED');
  expect(f.launch.snapshot().empty).toBe(false);
});

test('late authenticated empty and exit facts permit cleanup retry after a failed deadline', async () => {
  const f = fixture({ exitMs: 10 });
  f.frame('ready');
  f.frame('started');
  await f.launch.ready;
  await expect(f.launch.terminate()).rejects.toThrow('EMPTY_EXIT_NOT_CONFIRMED');
  expect(f.signals).toEqual(['SIGKILL']);
  f.frame('empty');
  f.exit();
  await f.launch.terminate();
  expect(f.launch.snapshot().empty).toBe(true);
});

test('cancellation while suspended never sends START and waits exact owner termination', async () => {
  const f = fixture();
  const pending = f.launch.terminate();
  f.frame('ready');
  expect(f.socket.writes.every((value) => value === `TERMINATE ${nonce}\n`)).toBe(true);
  f.frame('empty');
  f.exit();
  await pending;
  await expect(f.launch.ready).rejects.toThrow('BEFORE_START');
  expect(f.launch.snapshot().started).toBe(false);
});

test('startup timeout and malformed/unordered frames fail closed, never fabricate job-empty proof', async () => {
  for (const mode of ['foreign', 'out-of-order', 'deadline']) {
    const f = fixture({ startupMs: 10, exitMs: 10 });
    if (mode === 'foreign') f.frame('ready', { ownerPid: 9999 });
    if (mode === 'out-of-order') f.frame('started');
    await expect(f.launch.ready).rejects.toThrow('WINDOWS_JOB_');
    await expect(f.launch.terminate()).rejects.toThrow('EMPTY_EXIT_NOT_CONFIRMED');
    expect(f.launch.snapshot().empty).toBe(false);
    expect(f.signals.length).toBeGreaterThan(0);
    f.exit();
  }
});

test('helper failure before readiness can acknowledge zero without ever authorizing provider execution', async () => {
  const f = fixture();
  f.frame('failure', { providerPid: 0, stage: 'native-setup', code: 5 });
  await expect(f.launch.ready).rejects.toThrow('NATIVE_FAILURE_5');
  f.frame('empty', { providerPid: 0 });
  f.exit();
  await f.launch.terminate();
  expect(f.socket.writes).toEqual([]);
});

test('frame proof rejects nonzero jobs, foreign nonce, absent direct exit and wrong stages', () => {
  const good = { type: 'empty', nonce, ownerPid: 4123, providerPid: 5001, activeProcesses: 0, directExited: true, code: 0, stage: 'job-empty' };
  expect(validateWindowsJobFrame(good, nonce, 4123).activeProcesses).toBe(0);
  for (const changed of [{ activeProcesses: 1 }, { directExited: false }, { nonce: 'b'.repeat(64) }, { stage: 'pretend' }])
    expect(() => validateWindowsJobFrame({ ...good, ...changed }, nonce, 4123)).toThrow();
});

function pe(machine = 0x8664) {
  const buffer = Buffer.alloc(128);
  buffer.write('MZ');
  buffer.writeUInt32LE(64, 0x3c);
  buffer.writeUInt32LE(0x4550, 64);
  buffer.writeUInt16LE(machine, 68);
  return buffer;
}

test('native artifact requires bounded regular files, matching hash/protocol and actual PE architecture', async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'windows-job-contract-'))),
    binary = path.join(root, 'launcher.exe');
  try {
    const bytes = pe();
    await writeFile(binary, bytes);
    const receipt = { platform: 'win32', arch: 'x64', protocol: 1, binarySha256: createHash('sha256').update(bytes).digest('hex') };
    await writeFile(binary + '.json', JSON.stringify(receipt));
    expect(verifyWindowsJobBinary(binary, 'x64')).toBe(binary);
    expect(() => verifyWindowsJobBinary(binary, 'arm64')).toThrow('ARCH');
    await writeFile(binary + '.json', JSON.stringify({ ...receipt, binarySha256: '0'.repeat(64) }));
    expect(() => verifyWindowsJobBinary(binary, 'x64')).toThrow('NOT_ATTESTED');
    expect(() => validateWindowsPeArchitecture(Buffer.from('MZ'), 'x64')).toThrow('PE_INVALID');
    expect(() => validateWindowsPeArchitecture(pe(0x14c), 'x64')).toThrow('ARCH');
    if (process.platform !== 'win32') expect(() => spawnWindowsJob('never-run', [], {})).toThrow('PLATFORM_REQUIRED');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('stale retry socket events cannot invalidate the current authenticated job owner', async () => {
  const child = new EventEmitter() as ChildProcess;
  Object.assign(child, { pid: 4123, exitCode: null, signalCode: null });
  const signals: string[] = [];
  child.kill = ((signal: string) => {
    signals.push(signal);
    return true;
  }) as typeof child.kill;
  const sockets: SocketFixture[] = [];
  const launch = superviseWindowsJob(child, pipe, nonce, {
    connector: () => {
      const socket = new SocketFixture();
      sockets.push(socket);
      return socket as unknown as Socket;
    },
    startupMs: 1000,
    exitMs: 100,
  });
  const old = sockets[0];
  old.emit('error', Object.assign(Error('not listening yet'), { code: 'ENOENT' }));
  for (let i = 0; sockets.length < 2 && i < 30; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  expect(sockets).toHaveLength(2);
  const current = sockets[1];
  const frame = (type: string) =>
    current.emit(
      'data',
      JSON.stringify({
        type,
        nonce,
        ownerPid: 4123,
        providerPid: 5001,
        activeProcesses: type === 'empty' ? 0 : 1,
        directExited: type === 'empty',
        code: 0,
        stage: type === 'ready' ? 'assigned-suspended' : type === 'started' ? 'resumed' : 'job-empty',
      }) + '\n',
    );
  frame('ready');
  frame('started');
  await launch.ready;
  old.emit('close');
  old.emit('error', Object.assign(Error('late old pipe failure'), { code: 'ECONNRESET' }));
  old.emit('data', 'malformed stale frame\n');
  expect(signals).toEqual([]);
  expect(launch.snapshot()).toMatchObject({ started: true, empty: false });
  const done = launch.terminate();
  frame('empty');
  child.exitCode = 0;
  child.emit('exit', 0, null);
  await done;
  expect(signals).toEqual([]);
});

const nativeWin32 = test.skipIf(process.platform !== 'win32');
function privateEnvironment(root: string): NodeJS.ProcessEnv {
  return { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: root, TMP: root };
}
function readTreeLine(child: ChildProcess): Promise<{ pid: number; grandchildPid: number }> {
  return new Promise((resolve, reject) => {
    let data = '';
    const timer = setTimeout(() => reject(Error('OWNED_TREE_READY_TIMEOUT')), 5000);
    const fail = () => {
      clearTimeout(timer);
      reject(Error('OWNED_TREE_EXITED_EARLY'));
    };
    child.once('exit', fail);
    child.stdout!.on('data', (chunk) => {
      data += String(chunk);
      if (data.length > 1024) {
        clearTimeout(timer);
        reject(Error('OWNED_TREE_OUTPUT_BUDGET'));
        return;
      }
      if (data.includes('\n')) {
        clearTimeout(timer);
        child.removeListener('exit', fail);
        resolve(JSON.parse(data.slice(0, data.indexOf('\n'))));
      }
    });
  });
}

nativeWin32(
  'actual Windows job contains a detached grandchild, acknowledges zero, and leaves unrelated sentinel alive',
  async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'lilka-windows-job-native-'));
    let sentinel: ChildProcess | undefined, owned: ReturnType<typeof spawnWindowsJob> | undefined;
    let cleanupFailure: Error | null = null;
    try {
      const env = privateEnvironment(root);
      sentinel = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { cwd: root, env, stdio: 'ignore', windowsHide: true });
      expect(sentinel.pid).toBeGreaterThan(0);
      const program =
        "const {spawn}=require('node:child_process');const p=spawn(process.execPath,['-e',\"process.on('SIGTERM',()=>{});console.log(process.pid);setInterval(()=>{},1000)\"],{detached:true,stdio:['ignore','pipe','inherit']});p.stdout.once('data',data=>console.log(JSON.stringify({pid:process.pid,grandchildPid:Number(String(data).trim())})));process.on('SIGTERM',()=>{});setInterval(()=>{},1000)";
      owned = spawnWindowsJob(process.execPath, ['-e', program], { cwd: root, env });
      const ready = readTreeLine(owned.child);
      await owned.ready;
      const tree = await ready;
      expect(tree.pid).toBe(owned.snapshot().providerPid);
      expect(tree.grandchildPid).toBeGreaterThan(0);
      expect(() => process.kill(sentinel!.pid!, 0)).not.toThrow();
      await owned.terminate();
      expect(owned.snapshot().empty).toBe(true);
      expect(owned.child.exitCode !== null || owned.child.signalCode !== null).toBe(true);
      expect(() => process.kill(tree.pid, 0)).toThrow();
      expect(() => process.kill(tree.grandchildPid, 0)).toThrow();
      expect(() => process.kill(sentinel!.pid!, 0)).not.toThrow();
    } finally {
      let ownershipFailure: unknown;
      try {
        await owned?.terminate();
      } catch (error) {
        ownershipFailure = error;
      }
      if (sentinel?.pid && sentinel.exitCode === null && sentinel.signalCode === null) {
        const exit = new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('SENTINEL_EXIT_NOT_CONFIRMED')), 3000);
          sentinel!.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
        });
        sentinel.kill('SIGKILL');
        await exit;
      }
      if (!ownershipFailure) await rm(root, { recursive: true, force: true });
      else cleanupFailure = new Error(`WINDOWS_NATIVE_CLEANUP_INCOMPLETE:private root preserved at ${root}`, { cause: ownershipFailure });
    }
    if (cleanupFailure) throw cleanupFailure;
  },
  15000,
);

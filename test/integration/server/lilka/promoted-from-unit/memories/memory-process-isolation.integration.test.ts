import { expect, it } from 'bun:test';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { realpathSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryBackendKind } from '@/server/lilka/memories/domain/memory-runtime.types';
import { isolateMemoryProcess } from '@/server/lilka/memories/domain/services/memory-process-isolation';

it.skipIf(!['darwin', 'linux'].includes(process.platform))('contains an already-running memory process after its scope path is replaced', async () => {
  const root = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-memory-process-')));
  const scope = join(root, 'scope'),
    outside = join(root, 'outside'),
    installRoot = join(root, 'runtime');
  await mkdir(scope);
  await mkdir(outside);
  await mkdir(installRoot);
  await writeFile(join(scope, 'value'), 'owned');
  await writeFile(join(outside, 'value'), 'FOREIGN_MEMORY_SENTINEL');
  const runtime = { backend: MemoryBackendKind.OPERATIONAL, version: 'owned-fixture', installRoot, command: '/bin/sh' };
  const args = ['-c', '/bin/cat "$1/value" && /bin/echo owned > "$1/written"', 'owned-fixture', scope];
  let child: ReturnType<typeof spawn> | undefined;
  try {
    const valid = isolateMemoryProcess(runtime, scope, args);
    const result = spawnSync(valid.command, valid.args, { cwd: valid.cwd, env: valid.env, encoding: 'utf8', timeout: 5000 });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('owned');
    expect(await readFile(join(scope, 'written'), 'utf8')).toBe('owned\n');
    const waiting = isolateMemoryProcess(runtime, scope, [
      '-c',
      'echo ready; read resume; /bin/cat "$1/value"; /bin/echo changed > "$1/written"',
      'owned-fixture',
      scope,
    ]);
    child = spawn(waiting.command, waiting.args, { cwd: waiting.cwd, env: waiting.env, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '',
      errors = '';
    child.stdout!.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr!.on('data', (chunk) => {
      errors += chunk;
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        once(child.stdout!, 'data'),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Memory process did not start')), 3000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    expect(output).toContain('ready');
    await rename(scope, scope + '-original');
    await symlink(outside, scope);
    const exited = once(child, 'exit');
    child.stdin!.end('continue\n');
    const [code] = await exited;
    expect(code).not.toBe(0);
    expect(output).not.toContain('FOREIGN_MEMORY_SENTINEL');
    expect(errors).toMatch(/Operation not permitted|Permission denied/);
    await expect(readFile(join(outside, 'written'), 'utf8')).rejects.toThrow();
    expect(await readFile(join(outside, 'value'), 'utf8')).toBe('FOREIGN_MEMORY_SENTINEL');
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGKILL');
      await exited;
    }
    await rm(root, { recursive: true, force: true });
  }
});

it('blocks execution when filesystem isolation is unavailable instead of silently running unprotected', () => {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform')!;
  try {
    Object.defineProperty(process, 'platform', { value: 'unsupported-owned-fixture', configurable: true });
    expect(() =>
      isolateMemoryProcess({ backend: MemoryBackendKind.OPERATIONAL, version: 'owned', command: '/unused', installRoot: '/unused' }, '/unused/scope', []),
    ).toThrow('execution was blocked');
  } finally {
    Object.defineProperty(process, 'platform', descriptor);
  }
});

it.skipIf(!['darwin', 'linux'].includes(process.platform))('rejects a scope replaced before the engine starts', async () => {
  const root = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-memory-before-start-')));
  const scope = join(root, 'scope'),
    outside = join(root, 'outside'),
    installRoot = join(root, 'runtime');
  try {
    await mkdir(scope);
    await mkdir(outside);
    await mkdir(installRoot);
    await writeFile(join(outside, 'value'), 'FOREIGN_MEMORY_SENTINEL');
    const execution = isolateMemoryProcess({ backend: MemoryBackendKind.OPERATIONAL, version: 'owned', installRoot, command: '/bin/sh' }, scope, [
      '-c',
      '/bin/cat "$1/value"; /bin/echo changed > "$1/written"',
      'owned-fixture',
      scope,
    ]);
    await rename(scope, scope + '-original');
    await symlink(outside, scope);
    const result = spawnSync(execution.command, execution.args, { cwd: execution.cwd, env: execution.env, encoding: 'utf8', timeout: 5000 });
    expect(result.status).not.toBe(0);
    expect(result.stdout).not.toContain('FOREIGN_MEMORY_SENTINEL');
    await expect(readFile(join(outside, 'written'), 'utf8')).rejects.toThrow();
    expect(await readFile(join(outside, 'value'), 'utf8')).toBe('FOREIGN_MEMORY_SENTINEL');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it.skipIf(process.platform !== 'linux')('executes the launcher from the packaged runtime native directory', async () => {
  const root = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-memory-packaged-')));
  const scope = join(root, 'scope'),
    installRoot = join(root, 'engine'),
    nativeDir = join(root, 'runtime', 'native');
  const descriptor = Object.getOwnPropertyDescriptor(process, 'execPath')!;
  try {
    await mkdir(scope);
    await mkdir(installRoot);
    await mkdir(nativeDir, { recursive: true });
    const runtime = { backend: MemoryBackendKind.OPERATIONAL, version: 'owned', installRoot, command: '/bin/sh' };
    const args = ['-c', 'printf packaged > "$1/value"', 'owned-fixture', scope];
    const local = isolateMemoryProcess(runtime, scope, args);
    const packaged = join(nativeDir, 'memory-sandbox');
    await copyFile(local.command, packaged);
    Object.defineProperty(process, 'execPath', { value: join(root, 'runtime', 'bin', 'bun'), configurable: true });
    const execution = isolateMemoryProcess(runtime, scope, args);
    expect(execution.command).toBe(packaged);
    Object.defineProperty(process, 'execPath', descriptor);
    const result = spawnSync(execution.command, execution.args, { cwd: execution.cwd, env: execution.env, encoding: 'utf8', timeout: 5000 });
    expect(result.status).toBe(0);
    expect(await readFile(join(scope, 'value'), 'utf8')).toBe('packaged');
  } finally {
    Object.defineProperty(process, 'execPath', descriptor);
    await rm(root, { recursive: true, force: true });
  }
});

import { expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmod, lstat, mkdir, mkdtemp, open, readdir, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runLinuxIsolated } from '../../runner/linux/entry.mjs';
import {
  buildLinuxPolicy,
  linuxNamespaceCleanupAllowed,
  linuxProcessHasUid,
  linuxProcessObservationError,
  SYSTEM_READ_ROOTS,
} from '../../runner/linux/policy.mjs';
import { createLinuxReadView, writeSnapshotChunk } from '../../runner/linux/read-view.mjs';

async function writable(root: string) {
  const info = await lstat(root);
  if (info.isDirectory()) {
    await chmod(root, 0o700);
    for (const name of await readdir(root)) {
      if (name === '.env' || name.startsWith('.env.')) await unlink(path.join(root, name));
      else await writable(path.join(root, name));
    }
  }
}
async function fixture() {
  if (!process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const base = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'linux-contract-')),
    root = path.join(base, 'private'),
    source = path.join(base, 'source'),
    support = path.join(base, 'support');
  for (const folder of [root, source, support]) await mkdir(folder, { mode: 0o700 });
  const program = path.join(source, 'program');
  await writeFile(program, 'synthetic executable', { mode: 0o700 });
  return {
    base,
    root,
    source,
    support,
    program,
    close: async () => {
      await writable(base);
      await rm(base, { recursive: true, force: true });
    },
  };
}
test('Linux policy rejects writable aliases and oversized argv without treating broad host config as readable', async () => {
  const f = await fixture();
  try {
    expect(linuxProcessHasUid('Name:\tworker\nUid:\t501\t501\t501\t501\n', 501)).toBe(true);
    expect(linuxProcessHasUid('Uid:\t0\t0\t501\t0\n', 501)).toBe(true);
    expect(linuxProcessHasUid('Uid:\t0\t0\t0\t0\n', 501)).toBe(false);
    expect(() => linuxProcessHasUid('Uid:\tunknown\n', 501)).toThrow('LINUX_PROCESS_UID_UNKNOWN');
    expect(() => linuxProcessObservationError('EPERM')).toThrow('LINUX_PROCESS_OBSERVATION_UNKNOWN');
    expect(() => linuxProcessObservationError('EACCES')).toThrow('LINUX_PROCESS_OBSERVATION_UNKNOWN');
    expect(() => linuxProcessObservationError('ENOENT')).not.toThrow();
    expect(linuxNamespaceCleanupAllowed({ launched: true, closed: true, namespaceInode: null, remaining: [] })).toBe(false);
    expect(linuxNamespaceCleanupAllowed({ launched: true, closed: true, namespaceInode: 'pid:[123]', remaining: [12] })).toBe(false);
    expect(linuxNamespaceCleanupAllowed({ launched: true, closed: false, namespaceInode: 'pid:[123]', remaining: [] })).toBe(false);
    expect(linuxNamespaceCleanupAllowed({ launched: true, closed: true, namespaceInode: 'pid:[123]', remaining: [] })).toBe(true);
    expect(SYSTEM_READ_ROOTS).not.toContain('/etc');
    expect(SYSTEM_READ_ROOTS).not.toContain('/usr');
    await expect(buildLinuxPolicy({ root: f.root, readRoots: [f.base], command: [f.program], cwd: f.source })).rejects.toThrow('LINUX_READ_WRITE_ALIAS');
    await expect(buildLinuxPolicy({ root: f.root, readRoots: [f.source], command: [f.program, 'x'.repeat(65537)], cwd: f.source })).rejects.toThrow(
      'LINUX_ARGV_LIMIT',
    );
    const policy = await buildLinuxPolicy({ root: f.root, readRoots: [f.source], command: [f.program], cwd: f.source });
    expect(policy.status).toBe('UNVALIDATED_NATIVE_RUNTIME');
    await writeFile(path.join(f.source, '.env'), 'SYNTHETIC');
    await expect(buildLinuxPolicy({ root: f.root, readRoots: [path.join(f.source, '.env')], command: [f.program], cwd: f.source })).rejects.toThrow(
      'LINUX_ENV_READ_ROOT',
    );
    await symlink(path.join(f.source, '.env'), path.join(f.source, 'alias-root'));
    await expect(buildLinuxPolicy({ root: f.root, readRoots: [path.join(f.source, 'alias-root')], command: [f.program], cwd: f.source })).rejects.toThrow();
  } finally {
    await f.close();
  }
});
test('read view copies bounded bytes with digest and omits env files instead of mounting host directory aliases', async () => {
  const f = await fixture();
  try {
    const content = Buffer.alloc(300000, 0x61);
    await writeFile(path.join(f.source, 'public.bin'), content);
    await writeFile(path.join(f.source, '.env'), 'SYNTHETIC_DENIED');
    await writeFile(path.join(f.source, '.env.local'), 'SYNTHETIC_DENIED');
    const policy = await buildLinuxPolicy({ root: f.root, readRoots: [f.source], command: [f.program], cwd: f.source }),
      view = await createLinuxReadView(policy, f.support);
    expect(view.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(await readFile(path.join(view.bindings[0].source, 'public.bin'))).toEqual(content);
    expect((await readdir(view.bindings[0].source)).sort()).toEqual(['program', 'public.bin']);
    await writeFile(path.join(f.source, 'late.env'), 'not in snapshot');
    expect(await readdir(view.bindings[0].source)).not.toContain('late.env');
  } finally {
    await f.close();
  }
});
test('read view rejects environment symlinks and host/writable secret escapes', async () => {
  const f = await fixture();
  try {
    await writeFile(path.join(f.source, '.env'), 'SYNTHETIC_DENIED');
    await symlink(path.join(f.source, '.env'), path.join(f.source, 'innocent'));
    const policy = await buildLinuxPolicy({ root: f.root, readRoots: [f.source], command: [f.program], cwd: f.source });
    await expect(createLinuxReadView(policy, f.support)).rejects.toThrow('LINUX_SNAPSHOT_ENV_SYMLINK');
  } finally {
    await f.close();
  }
  const other = await fixture();
  try {
    await writeFile(path.join(other.root, 'secret'), 'SYNTHETIC_DENIED');
    await symlink(path.join(other.root, 'secret'), path.join(other.source, 'escape'));
    const policy = await buildLinuxPolicy({ root: other.root, readRoots: [other.source], command: [other.program], cwd: other.source });
    await expect(createLinuxReadView(policy, other.support)).rejects.toThrow('LINUX_SNAPSHOT_SYMLINK_ESCAPE');
  } finally {
    await other.close();
  }
});
test('snapshot write-all handles actual partial filesystem writes and rejects zero progress', async () => {
  const f = await fixture();
  try {
    const handle = await open(path.join(f.support, 'partial'), 'wx+'),
      bytes = Buffer.from('EXACT_PARTIAL_WRITE_CONTENT');
    try {
      await writeSnapshotChunk(
        { write: (buffer: Buffer, offset: number, length: number) => handle.write(buffer, offset, Math.min(length, 3)) },
        bytes,
        bytes.length,
      );
    } finally {
      await handle.close();
    }
    expect(await readFile(path.join(f.support, 'partial'))).toEqual(bytes);
    await expect(writeSnapshotChunk({ write: async () => ({ bytesWritten: 0 }) }, bytes, bytes.length)).rejects.toThrow('LINUX_SNAPSHOT_ZERO_WRITE');
  } finally {
    await f.close();
  }
});
test('non-Linux native executable and entry fail closed; this contract does not validate Linux runtime isolation', async () => {
  if (process.platform === 'linux') throw Error('Run native Linux gate explicitly: bun runner/linux/entry.mjs --selftest');
  const f = await fixture();
  try {
    const source = fileURLToPath(new URL('../../fixtures/native/linux-harness-launcher.c', import.meta.url)),
      binary = path.join(f.support, 'native-unsupported');
    execFileSync('/usr/bin/cc', [source, '-o', binary], { timeout: 10000, maxBuffer: 1048576, env: { PATH: '/usr/bin:/bin', HOME: f.root, TMPDIR: f.root } });
    const result = spawnSync(binary, [], { encoding: 'utf8', timeout: 1000 });
    expect(result.status).toBe(78);
    expect(result.stderr).toContain('UNSUPPORTED');
    await expect(runLinuxIsolated({ selftest: true })).rejects.toThrow('UNVALIDATED_NATIVE_RUNTIME');
  } finally {
    await f.close();
  }
});

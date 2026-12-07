import { expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cleanupOwnedSkillStages, createOwnedSkillStage } from '@/server/lilka/skills/outbound/adapters/skill-staging-ownership';

async function fixture() {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_H01_REQUIRED');
  const root = await realpath(await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'stages-')));
  const child = spawn(process.execPath, ['--no-env-file', '-e', 'console.log(process.pid)'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const pid = child.pid!;
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  const stage = async (patch = {}) => {
    const directory = await createOwnedSkillStage(root);
    await mkdir(path.join(directory, 'next'));
    await writeFile(path.join(directory, 'next', 'fixture.txt'), 'canonical staging fixture');
    const owner = JSON.parse(await readFile(path.join(directory, 'owner-v1.json'), 'utf8'));
    await writeFile(path.join(directory, 'owner-v1.json'), JSON.stringify({ ...owner, pid, ...patch }));
    return directory;
  };
  return { root, pid, stage, close: () => rm(root, { recursive: true, force: true }) };
}
async function present(file: string) {
  return lstat(file).then(
    () => true,
    () => false,
  );
}
test('dead actual child staging next-only is removed, live owner is preserved, reopening remains idempotent', async () => {
  const f = await fixture();
  try {
    const dead = await f.stage(),
      live = await f.stage({ pid: process.pid });
    const report = await cleanupOwnedSkillStages(f.root);
    expect(report).toMatchObject({ removed: 1, skipped: 1, status: 'completed', logicalBytes: 25 });
    expect(await present(dead)).toBe(false);
    expect(await present(live)).toBe(true);
    expect((await cleanupOwnedSkillStages(f.root)).removed).toBe(0);
  } finally {
    await f.close();
  }
});
test('unknown, backup, foreign owner/root, symlink and partial descriptors never authorize deletion', async () => {
  const f = await fixture();
  try {
    const directories = [];
    for (const patch of [
      { hostname: 'foreign.invalid' },
      { root: f.root + '-foreign' },
      { rootIno: 'wrong' },
      { version: 2 },
      { createdAt: 1792640000000 },
      { unexpected: 'must-not-authorize' },
      { nonce: '------------------------------------' },
    ])
      directories.push(await f.stage(patch));
    const backup = await f.stage();
    await mkdir(path.join(backup, 'previous'));
    directories.push(backup);
    const fileNext = await f.stage();
    await rm(path.join(fileNext, 'next'), { recursive: true });
    await writeFile(path.join(fileNext, 'next'), 'unexpected regular file');
    directories.push(fileNext);
    const malformed = await f.stage();
    await writeFile(path.join(malformed, 'owner-v1.json'), '{');
    directories.push(malformed);
    const legacy = await mkdtemp(path.join(f.root, '.lilka-skill-'));
    await mkdir(path.join(legacy, 'next'));
    directories.push(legacy);
    const linked = await f.stage();
    await symlink(f.root, path.join(linked, 'next', 'link'));
    directories.push(linked);
    const partial = await mkdtemp(path.join(f.root, '.lilka-skill-'));
    await writeFile(path.join(partial, '.owner-pending'), '{}');
    directories.push(partial);
    const result = await cleanupOwnedSkillStages(f.root);
    expect(result.removed).toBe(0);
    expect(result.skipped).toBe(directories.length);
    expect(result.skipReasons.FOREIGN_OWNER).toBe(7);
    expect(Object.values(result.skipReasons).reduce((a, b) => a + b, 0)).toBe(result.skipped);
    for (const directory of directories) expect(await present(directory)).toBe(true);
  } finally {
    await f.close();
  }
});
test('metadata inventory and byte budget preserve oversized stage explicitly', async () => {
  const f = await fixture();
  try {
    const directory = await f.stage();
    const file = await import('node:fs/promises');
    await file.truncate(path.join(directory, 'next', 'fixture.txt'), 32 * 1024 * 1024 + 1);
    expect(await cleanupOwnedSkillStages(f.root)).toMatchObject({ removed: 0, skipped: 1, status: 'bounded' });
    expect(await present(directory)).toBe(true);
  } finally {
    await f.close();
  }
});
test('real creator SIGKILL is eligible on fresh cleanup while its live stage remains protected before exit', async () => {
  const f = await fixture();
  let child;
  try {
    const helper = path.resolve(import.meta.dir, '../../../../../src/server/lilka/skills/outbound/adapters/skill-staging-ownership.ts');
    child = spawn(
      process.execPath,
      [
        '--no-env-file',
        '-e',
        `const {createOwnedSkillStage}=await import(${JSON.stringify(helper)});const fs=await import('node:fs/promises');const path=await import('node:path');const directory=await createOwnedSkillStage(${JSON.stringify(f.root)});await fs.mkdir(path.join(directory,'next'));await fs.writeFile(path.join(directory,'next','fixture'),'fixture');console.log(directory);setTimeout(()=>process.exit(124),10000);`,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const exited = new Promise((resolve) => child.once('close', resolve));
    const directory = await new Promise<string>((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(Error('CREATOR_TIMEOUT')), 3000);
      child.stdout.on('data', (chunk) => {
        output += chunk.toString();
        if (output.includes('\n')) {
          clearTimeout(timer);
          resolve(output.trim());
        }
      });
      child.once('error', reject);
      child.once('exit', () => {
        if (!output.includes('\n')) {
          clearTimeout(timer);
          reject(Error('CREATOR_EARLY_EXIT'));
        }
      });
    });
    expect((await cleanupOwnedSkillStages(f.root)).removed).toBe(0);
    child.kill('SIGKILL');
    await exited;
    expect((await cleanupOwnedSkillStages(f.root)).removed).toBe(1);
    expect(await present(directory)).toBe(false);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const closed = new Promise((resolve) => child.once('close', resolve));
      child.kill('SIGKILL');
      await closed;
    }
    await f.close();
  }
});
test('adapter cleans before warm-cache lookup only once per resolved root and fresh adapter retries on reopen', async () => {
  const f = await fixture();
  try {
    const { SkillFilesystemAdapter } = await import('@/server/lilka/skills/outbound/adapters/skill-filesystem.adapter');
    const logger = { setContext() {}, info() {}, debug() {}, warn() {}, error() {} };
    const adapter = new SkillFilesystemAdapter(logger as never);
    Object.defineProperty(adapter, 'skillsDir', { value: f.root });
    const first = await f.stage();
    expect(await adapter.hasCurrentRevision('absent', 'revision')).toBe(false);
    expect(await present(first)).toBe(false);
    const later = await f.stage();
    await adapter.hasCurrentRevision('absent', 'revision');
    expect(await present(later)).toBe(true);
    const reopened = new SkillFilesystemAdapter(logger as never);
    Object.defineProperty(reopened, 'skillsDir', { value: f.root });
    await reopened.hasCurrentRevision('absent', 'revision');
    expect(await present(later)).toBe(false);
  } finally {
    await f.close();
  }
});

import { expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { discoverGitRepositories, invalidateGitRepositoryDiscoveryCache } from '@/server/shared/helpers/git-workspace.helper';

const exec = promisify(execFile);

it('bounds real Git subprocesses in a wide tree and refreshes created/deleted repositories', async () => {
  const temp = await realpath(await mkdtemp(join(tmpdir(), 'lilka-wide-git-')));
  const root = join(temp, 'workspace');
  const bin = join(temp, 'bin');
  const log = join(temp, 'calls.jsonl');
  const previousPath = process.env.PATH;
  const git = (await exec('which', ['git'])).stdout.trim();
  try {
    await mkdir(root);
    await mkdir(bin);
    for (let n = 0; n < 80; n++) {
      const path = join(root, `repo-${String(n).padStart(3, '0')}`);
      await mkdir(path);
      await exec(git, ['init', '-q', path]);
    }
    for (let n = 0; n < 500; n++) await mkdir(join(root, `tree-${n}`, 'nested', 'deeper'), { recursive: true });
    await exec(git, ['init', '-q', join(root, 'tree-0', 'nested')]);
    await exec(git, ['init', '-q', join(root, 'node_modules')]);
    await writeFile(
      join(bin, 'git'),
      `#!${process.execPath}\nimport {appendFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';const log=${JSON.stringify(log)};appendFileSync(log,JSON.stringify({phase:'start',pid:process.pid,cwd:process.cwd()})+'\\n');const result=spawnSync(${JSON.stringify(git)},process.argv.slice(2),{stdio:'inherit'});appendFileSync(log,JSON.stringify({phase:'end',pid:process.pid})+'\\n');process.exit(result.status??1);\n`,
      { mode: 0o755 },
    );
    process.env.PATH = `${bin}:${previousPath}`;
    const start = performance.now();
    const repos = await discoverGitRepositories(root, { fresh: true });
    const elapsedMs = performance.now() - start;
    const events = (await readFile(log, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    const running = new Set<number>();
    let peak = 0;
    for (const event of events) {
      if (event.phase === 'start') {
        running.add(event.pid);
        peak = Math.max(peak, running.size);
        expect(dirname(event.cwd)).toBe(root);
        expect(event.cwd).not.toContain('node_modules');
      } else running.delete(event.pid);
    }
    expect(running.size).toBe(0);
    expect(peak).toBeLessThanOrEqual(8);
    expect(repos).toHaveLength(65);
    expect(events.filter((event) => event.phase === 'start').length).toBeLessThanOrEqual(72);
    expect(elapsedMs).toBeLessThan(15000);
    console.log('Wide Git discovery measured', {
      directRepositories: 80,
      extraDirectories: 1500,
      returned: repos.length,
      peak,
      elapsedMs: Math.round(elapsedMs),
    });
    process.env.PATH = previousPath;
    for (let n = 0; n < 80; n++) await rm(join(root, `repo-${String(n).padStart(3, '0')}`), { recursive: true });
    await exec(git, ['init', '-q', join(root, 'new-repo')]);
    expect(await discoverGitRepositories(root, { fresh: true })).toEqual([join(root, 'new-repo')]);
    await rm(join(root, 'new-repo'), { recursive: true });
    await invalidateGitRepositoryDiscoveryCache(root);
    expect(await discoverGitRepositories(root)).toEqual([]);
  } finally {
    process.env.PATH = previousPath;
    await invalidateGitRepositoryDiscoveryCache(root);
    await rm(temp, { recursive: true, force: true });
  }
}, 30_000);

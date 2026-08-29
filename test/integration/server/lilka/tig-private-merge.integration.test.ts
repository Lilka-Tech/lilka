import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitTigPrivateAdapter } from '@/server/lilka/tig/outbound/adapters/git-tig-private.adapter';

const dirs: string[] = [];
const git = (cwd: string, ...args: string[]) => {
  const result = Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
};
const commit = (cwd: string, file: string, body: string, message: string) => {
  writeFileSync(join(cwd, file), body); git(cwd, 'add', file); git(cwd, 'commit', '-m', message); return git(cwd, 'rev-parse', 'HEAD');
};

afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe('TIG private three-way merge', () => {
  it('produces a tree for independent edits and reports conflicts without touching HEAD', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'lilka-tig-merge-')); dirs.push(cwd);
    git(cwd, 'init', '-b', 'main'); git(cwd, 'config', 'user.name', 'Test'); git(cwd, 'config', 'user.email', 'test@example.com');
    const base = commit(cwd, 'base.txt', 'base\n', 'base');
    git(cwd, 'checkout', '-b', 'current'); const current = commit(cwd, 'current.txt', 'current\n', 'current');
    git(cwd, 'checkout', '-b', 'incoming', base); const incoming = commit(cwd, 'incoming.txt', 'incoming\n', 'incoming');
    const head = git(cwd, 'rev-parse', 'HEAD');
    const adapter = new GitTigPrivateAdapter();
    const merged = await adapter.mergeTrees(cwd, base, current, incoming);
    expect(merged.treeSha).toBeTruthy();
    expect(git(cwd, 'rev-parse', 'HEAD')).toBe(head);

    git(cwd, 'checkout', '-B', 'left', base); const left = commit(cwd, 'base.txt', 'left\n', 'left');
    git(cwd, 'checkout', '-B', 'right', base); const right = commit(cwd, 'base.txt', 'right\n', 'right');
    const conflicted = await adapter.mergeTrees(cwd, base, left, right);
    expect(conflicted.treeSha).toBeUndefined();
    expect(conflicted.conflicts.some((line) => line.includes('base.txt'))).toBe(true);
  });
});

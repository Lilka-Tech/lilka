import { expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { GIT_SHARED, GIT_TOOL_SPECS, type GitToolSpec } from '@/server/lilka/tools/outbound/seed/dotagents-git-tools.data';

const runner = new DotAgentsScriptRunnerService();
const spec = (slug: string): GitToolSpec => {
  const found = GIT_TOOL_SPECS.find((tool) => tool.slug === slug);
  if (!found) throw new Error(`Missing tool ${slug}`);
  return found;
};
const run = (slug: string, args: Record<string, unknown>, projectRoot: string) =>
  runner.execute({
    files: { [`${slug}.ts`]: spec(slug).source, '_git.ts': GIT_SHARED },
    entrypoint: `${slug}.ts`,
    args,
    context: { projectRoot },
  }) as Promise<{ output: string; exitCode: number | null; timedOut: boolean }>;

it('runs the DotAgents git tools against a real repository', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-dotagents-git-'));
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  try {
    execFileSync('git', ['init', root]);
    git('config', 'user.email', 'qa@example.com');
    git('config', 'user.name', 'QA');
    await writeFile(join(root, 'a.txt'), 'first\n');
    expect((await run('git_status', {}, root)).output).toContain('No commits yet');
    await run('git_add', { files: ['a.txt'] }, root);
    expect((await run('git_commit', { message: 'first commit' }, root)).exitCode).toBe(0);
    expect((await run('git_log', { limit: 5 }, root)).output).toContain('first commit');
    expect((await run('git_branch_create', { name: 'feature' }, root)).exitCode).toBe(0);
    expect((await run('git_branch_list', {}, root)).output).toContain('feature');
    await run('git_branch_checkout', { name: 'feature' }, root);
    await writeFile(join(root, 'a.txt'), 'first\nsecond\n');
    expect((await run('git_diff', {}, root)).output).toContain('+second');
    await run('git_stash', { message: 'wip' }, root);
    expect((await run('git_stash_list', {}, root)).output).toContain('wip');
    await run('git_stash_pop', {}, root);
    await run('git_tag_create', { name: 'v1', message: 'release' }, root);
    expect((await run('git_tag_list', {}, root)).output).toContain('v1');
    expect((await run('git_remote_list', {}, root)).output).toBe('');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60_000);

it('rejects unsafe file paths and repository URLs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-dotagents-git-'));
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  try {
    execFileSync('git', ['init', root]);
    git('config', 'user.email', 'qa@example.com');
    git('config', 'user.name', 'QA');
    await expect(run('git_add', { files: ['../secret'] }, root)).rejects.toThrow(/Path traversal/);
    await expect(run('git_clone', { repo: 'file:///etc' }, root)).rejects.toThrow(/Invalid repository URL/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60_000);

import { expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { SHELL_SHARED, SHELL_TOOL_SPECS, type ShellToolSpec } from '@/server/lilka/tools/outbound/seed/dotagents-shell-tools.data';

const runner = new DotAgentsScriptRunnerService();
const spec = (slug: string): ShellToolSpec => {
  const found = SHELL_TOOL_SPECS.find((tool) => tool.slug === slug);
  if (!found) throw new Error(`Missing tool ${slug}`);
  return found;
};
const run = (slug: string, args: Record<string, unknown>, projectRoot: string) =>
  runner.execute({
    files: { [`${slug}.ts`]: spec(slug).source, '_shell.ts': SHELL_SHARED },
    entrypoint: `${slug}.ts`,
    args,
    context: { projectRoot },
  }) as Promise<{ output: string; exitCode: number | null; signal: string | null; timedOut: boolean }>;

it('runs the DotAgents shell tools end to end', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-dotagents-shell-'));
  try {
    const pwd = await run('shell_print_work_directory', {}, root);
    expect(pwd.exitCode).toBe(0);
    expect(pwd.output).toContain(basename(root));
    const echo = await run('shell_echo', { text: 'hello world' }, root);
    expect(echo).toMatchObject({ exitCode: 0, timedOut: false });
    expect(echo.output.trim()).toBe('hello world');
    const direct = await run('run_shell', { command: 'printf ok' }, root);
    expect(direct.output).toBe('ok');
    await writeFile(join(root, 'notes.txt'), 'alpha\nbeta\ngamma\n');
    expect((await run('shell_cat', { paths: ['notes.txt'] }, root)).output).toBe('alpha\nbeta\ngamma\n');
    expect((await run('shell_head', { path: 'notes.txt', lines: 1 }, root)).output).toBe('alpha\n');
    expect((await run('shell_tail', { path: 'notes.txt', lines: 1 }, root)).output).toBe('gamma\n');
    expect((await run('shell_wc', { path: 'notes.txt', lines: true }, root)).output).toContain('3');
    expect((await run('shell_grep', { pattern: 'beta', path: '.' }, root)).output).toContain('notes.txt');
    expect((await run('shell_find', { name: '*.txt', path: '.' }, root)).output).toContain('notes.txt');
    expect((await run('shell_which', { command: 'sh' }, root)).exitCode).toBe(0);
    const listing = await run('shell_ls', { path: '.', long: true }, root);
    expect(listing.output).toContain('notes.txt');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60_000);

it('rejects a working directory outside the workspace', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-dotagents-shell-'));
  try {
    await expect(run('run_shell', { command: 'pwd', cwd: '/etc' }, root)).rejects.toThrow(/outside the workspace/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60_000);

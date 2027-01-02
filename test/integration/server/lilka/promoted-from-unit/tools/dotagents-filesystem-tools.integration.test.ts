import { expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { FILESYSTEM_SHARED, FILESYSTEM_TOOL_SPECS, type FileSystemToolSpec } from '@/server/lilka/tools/outbound/seed/dotagents-filesystem-tools.data';

const runner = new DotAgentsScriptRunnerService();
const spec = (slug: string): FileSystemToolSpec => {
  const found = FILESYSTEM_TOOL_SPECS.find((tool) => tool.slug === slug);
  if (!found) throw new Error(`Missing tool ${slug}`);
  return found;
};
const run = (slug: string, args: Record<string, unknown>, projectRoot: string) =>
  runner.execute({
    files: { [`${slug}.ts`]: spec(slug).source, '_workspace.ts': FILESYSTEM_SHARED },
    entrypoint: `${slug}.ts`,
    args,
    context: { projectRoot },
  });

it('runs the DotAgents filesystem tools end to end', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-dotagents-fs-'));
  try {
    expect(await run('file_write', { path: 'notes.txt', content: 'hello' }, root)).toContain('Successfully wrote');
    expect(await run('file_append', { path: 'notes.txt', content: '\nworld' }, root)).toContain('Appended');
    expect(await run('file_read', { path: 'notes.txt' }, root)).toBe('[notes.txt: lines 1-2 of 2]\n1| hello\n2| world');
    expect(await run('file_read', { path: 'notes.txt', lineNumbers: false }, root)).toBe('[notes.txt: lines 1-2 of 2]\nhello\nworld');
    expect(await run('file_line_count', { path: 'notes.txt' }, root)).toBe('Line count: 2');
    expect(await run('file_read_range', { path: 'notes.txt', start: 2, end: 2 }, root)).toBe('[notes.txt: lines 2-2 of 2]\n2| world');
    expect(await run('file_replace_text', { path: 'notes.txt', search: 'world', replace: 'lilka' }, root)).toContain('Replaced');
    expect(await readFile(join(root, 'notes.txt'), 'utf8')).toBe('hello\nlilka');
    expect(String(await run('dir_list', { path: '.' }, root))).toContain('notes.txt');
    await run('dir_create', { path: 'nested/deep' }, root);
    expect(String(await run('file_list', { path: 'nested' }, root))).toContain('deep');
    await run('file_copy', { from: 'notes.txt', to: 'nested/copy.txt' }, root);
    expect(await run('file_read', { path: 'nested/copy.txt', lineNumbers: false }, root)).toBe('[nested/copy.txt: lines 1-2 of 2]\nhello\nlilka');
    await run('file_rename', { from: 'nested/copy.txt', to: 'nested/renamed.txt' }, root);
    await run('file_move', { from: 'nested/renamed.txt', to: 'moved.txt' }, root);
    expect(await run('file_read', { path: 'moved.txt', lineNumbers: false }, root)).toBe('[moved.txt: lines 1-2 of 2]\nhello\nlilka');
    await run('file_delete', { path: 'moved.txt' }, root);
    expect(String(await run('file_find', { pattern: 'notes', path: '.' }, root))).toContain('notes.txt');
    expect(String(await run('file_search', { query: 'lilka', path: '.' }, root))).toContain('notes.txt');
    expect(String(await run('file_stat', { path: 'notes.txt' }, root))).toContain('Is File: true');
    expect(String(await run('file_diff', { fileA: 'notes.txt', fileB: 'notes.txt' }, root))).toBe('Files are identical');
    expect(JSON.stringify(await run('find_project_folders', { cwd: '.', query: 'nested' }, root))).toContain('nested');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('refuses paths outside the project workspace', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-dotagents-fs-'));
  try {
    await expect(run('file_read', { path: '/etc/hosts' }, root)).rejects.toThrow(/outside the workspace boundary/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

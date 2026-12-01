import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
function service(localFolderPath: string) {
  return new WorktreeService({ findOneBy: async () => ({ id: 'plain', localFolderPath }) } as never, {} as never, {} as never, {} as never);
}
test('non-Git project lists no worktrees and opens a terminal only at its real configured root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-plain-terminal-'));
  roots.push(root);
  const folder = join(root, 'project');
  const sibling = join(root, 'sibling');
  await mkdir(folder);
  await mkdir(sibling);
  await symlink(sibling, join(folder, 'escape'));
  const subject = service(folder);
  expect(await subject.listProjectWorktrees('plain')).toEqual({ repositories: [], selection: null, workspacePath: await realpath(folder) });
  expect(await subject.resolveInteractiveTerminalPath('plain', {})).toBe(await realpath(folder));
  expect(await subject.resolveInteractiveTerminalPath('plain', { worktreePath: folder })).toBe(await realpath(folder));
  await expect(subject.resolveInteractiveTerminalPath('plain', { worktreePath: sibling })).rejects.toThrow('configured project folder');
  await expect(subject.resolveInteractiveTerminalPath('plain', { worktreePath: join(folder, 'escape') })).rejects.toThrow('configured project folder');
  await expect(subject.resolveInteractiveTerminalPath('plain', { repositoryPath: folder })).rejects.toThrow('no Git checkout');
});
test('Default exposes its configured terminal root without enumerating Git repositories', async () => {
  const subject = service(homedir());
  expect((await subject.listProjectWorktrees('plain')).repositories).toEqual([]);
  expect(await subject.resolveInteractiveTerminalPath('plain', {})).toBe(await realpath(homedir()));
});

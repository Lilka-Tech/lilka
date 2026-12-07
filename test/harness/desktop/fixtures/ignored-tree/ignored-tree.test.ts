import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, symlink } from 'node:fs/promises';
import path from 'node:path';
import { createIgnoredTree } from './index.mjs';

test('owned ignored-tree fixture counts real files and rejects outside paths, symlink escape and cancellation', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const root = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'ignored-tree-'));
  const workspace = path.join(root, 'project');
  await mkdir(workspace);
  const result = await createIgnoredTree({ workspace, ownedWorkspaces: root, count: 205 });
  expect(result.fileCount).toBe(205);
  expect(result.directoryCount).toBe(3);
  expect(await readFile(path.join(result.root, 'fixture-bucket-0002', 'ignored-000204.txt'), 'utf8')).toBe('ignored-fixture-204\n');
  await expect(createIgnoredTree({ workspace: root, ownedWorkspaces: workspace, count: 1 })).rejects.toThrow('NOT_OWNED');
  const linked = path.join(root, 'linked');
  await mkdir(linked);
  await symlink(result.root, path.join(linked, 'node_modules'));
  await expect(createIgnoredTree({ workspace: linked, ownedWorkspaces: root, count: 1 })).rejects.toThrow('UNSAFE');
  const cancelled = path.join(root, 'cancelled');
  await mkdir(cancelled);
  const abort = new AbortController();
  abort.abort(Error('fixture-stopped'));
  await expect(createIgnoredTree({ workspace: cancelled, ownedWorkspaces: root, count: 1, signal: abort.signal })).rejects.toThrow('fixture-stopped');
  for (const count of [0, 100001, NaN]) await expect(createIgnoredTree({ workspace, ownedWorkspaces: root, count })).rejects.toThrow('COUNT_INVALID');
});

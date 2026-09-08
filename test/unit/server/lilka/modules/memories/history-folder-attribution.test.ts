import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { attributeCurrentHistoryProject, verifiedHistoryFolder } from '@/server/lilka/memories/domain/services/history-folder-attribution';

test('folder attribution remains within the current project root and preserves ambiguity', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'history-folder-'));
  try {
    const base = await realpath(temporary),
      root = join(base, 'project'),
      sibling = join(base, 'project-other');
    await mkdir(root);
    await mkdir(sibling);
    await writeFile(join(root, 'document.txt'), 'synthetic');
    const rule = { projectId: 'a', authorized: true, kind: 'folder' as const, value: root };
    const event = { canonicalPath: join(root, 'document.txt'), appId: 'editor' };
    expect(await verifiedHistoryFolder(root, root)).toBe(true);
    expect(await verifiedHistoryFolder(sibling, root)).toBe(false);
    await symlink(sibling, join(root, 'alias'));
    expect(await verifiedHistoryFolder(join(root, 'alias'), root)).toBe(false);
    expect(await attributeCurrentHistoryProject(event, [rule], async () => ({ localFolderPath: root }))).toEqual({ projectId: 'a', ambiguous: false });
    expect(await attributeCurrentHistoryProject(event, [rule], async () => ({ localFolderPath: sibling }))).toEqual({ projectId: null, ambiguous: false });
    expect(
      await attributeCurrentHistoryProject(event, [rule, { ...rule, projectId: 'b', kind: 'app', value: 'editor' }], async () => {
        throw new Error('Must preserve conflict');
      }),
    ).toEqual({ projectId: null, ambiguous: true });
    await expect(
      attributeCurrentHistoryProject(event, [rule], async () => {
        throw new Error('Permission revoked');
      }),
    ).rejects.toThrow('Permission revoked');
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsFileMutex } from '@/server/lilka/memories/domain/services/dotagents-file-mutex';
import { DotAgentsMemoryFilesService } from '@/server/lilka/memories/domain/services/dotagents-memory-files.service';

describe('DotAgentsMemoryFilesService directory explorer', () => {
  let root: string;
  let service: DotAgentsMemoryFilesService;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'lilka-memory-tree-'));
    service = new DotAgentsMemoryFilesService(new DotAgentsFileMutex());
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('lists real folders, empty subfolders, and files without inventing virtual entries', async () => {
    const empty = await service.listDirectoryTree(root);
    expect(empty.entries).toEqual([]);

    await service.createMemoryDirectory(root, 'domains/billing');
    await service.writeMemoryFile(root, 'domains/billing/overview.md', '# Billing\n');
    await service.createMemoryDirectory(root, 'scratch');
    await service.writeMemoryFile(root, 'notes.md', 'Hello');

    const tree = await service.listDirectoryTree(root);
    expect(tree.entries.map((entry) => `${entry.kind}:${entry.name}`)).toEqual(['directory:domains', 'directory:scratch', 'file:notes.md']);
    expect(tree.entries[0]?.children?.[0]?.relativePath).toBe('domains/billing');
    expect(tree.entries[0]?.children?.[0]?.children?.[0]?.relativePath).toBe('domains/billing/overview.md');
    expect(tree.entries[1]?.children).toEqual([]);

    const read = await service.readMemoryFile(root, 'notes.md');
    expect(read?.content).toBe('Hello');

    await service.deleteMemoryEntry(root, 'scratch');
    const afterDelete = await service.listDirectoryTree(root);
    expect(afterDelete.entries.some((entry) => entry.name === 'scratch')).toBe(false);
  });

  it('rejects path traversal escaping .agents/memory', async () => {
    await expect(service.readMemoryFile(root, '../secrets.md')).rejects.toThrow();
    await expect(service.writeMemoryFile(root, '../../evil.md', 'nope')).rejects.toThrow();
    await expect(service.createMemoryDirectory(root, '../outside')).rejects.toThrow();
  });
});

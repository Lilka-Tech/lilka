import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rm, stat, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HistoryPrivateStorageService } from '@/server/lilka/memories/domain/services/history-private-storage.service';

it('stores immutable private evidence through native containment and rejects symlink reads', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-history-storage-'));
  const previous = process.env.LILKA_DATA_DIR;
  const host = process as NodeJS.Process & { resourcesPath?: string },
    previousResources = host.resourcesPath;
  process.env.LILKA_DATA_DIR = directory;
  try {
    if (process.env.LILKA_CHECKPOINT_NATIVE_BINARY) {
      await mkdir(join(directory, 'runtime/native'), { recursive: true });
      await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY, join(directory, 'runtime/native/harness-fs.node'));
      host.resourcesPath = directory;
    }
    const owner = randomUUID();
    const files = new HistoryPrivateStorageService();
    const filename = `${randomUUID()}.events.json`;
    await files.write(owner, filename, { text: 'private fixture' });
    expect(await files.read(owner, filename)).toEqual({ text: 'private fixture' });
    await expect(files.write(owner, filename, { text: 'replacement' })).rejects.toThrow();
    if (process.platform !== 'win32') expect((await stat(join(directory, 'computer-history', owner))).mode & 0o777).toBe(0o700);
    await expect(files.read(owner, '../outside')).rejects.toThrow('Invalid');
    const alias = `${randomUUID()}.events.json`;
    await symlink(join(directory, 'computer-history', owner, filename), join(directory, 'computer-history', owner, alias));
    await expect(files.read(owner, alias)).rejects.toThrow();
    await expect(files.write(owner, `${randomUUID()}.events.json`, {})).rejects.toThrow();
    await expect(files.remove(owner, alias)).rejects.toThrow('Unsafe history removal target');
    expect(await files.read(owner, filename)).toEqual({ text: 'private fixture' });
    // Remove only the synthetic link as fixture cleanup, not through the service.
    await rm(join(directory, 'computer-history', owner, alias));
    await files.remove(owner, filename);
    await expect(files.read(owner, filename)).rejects.toThrow('Private history artifact is unavailable or invalid');
    const oversized = `${randomUUID()}.events.json`;
    await files.write(owner, oversized, 'x'.repeat(9 * 1024 * 1024));
    await expect(files.read(owner, oversized)).rejects.toThrow('Private history artifact is unavailable or invalid');
    process.env.LILKA_DATA_DIR = 'relative-private-history-profile';
    await expect(files.write(owner, filename, { text: 'must not be persisted in the working directory' })).rejects.toThrow('absolute');
  } finally {
    if (previousResources === undefined) delete host.resourcesPath;
    else host.resourcesPath = previousResources;
    if (previous === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

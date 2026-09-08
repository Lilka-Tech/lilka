import { expect, it } from 'bun:test';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { historyStorageInventory } from '@/server/lilka/memories/domain/services/history-storage-inventory';

it.skipIf(!process.env.LILKA_CHECKPOINT_NATIVE_BINARY)(
  'counts unindexed files and desktop queues through native containment and rejects redirects',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lilka-storage-inventory-'));
    const host = process as NodeJS.Process & { resourcesPath?: string },
      previous = host.resourcesPath;
    try {
      await mkdir(join(directory, 'runtime/native'), { recursive: true });
      await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY!, join(directory, 'runtime/native/harness-fs.node'));
      host.resourcesPath = directory;
      const root = join(directory, 'private');
      await mkdir(join(root, 'desktop-pending'), { recursive: true });
      await mkdir(join(root, 'desktop-status-pending'));
      await writeFile(join(root, 'unindexed.events.json'), 'abc');
      await writeFile(join(root, 'desktop-pending', 'receipt.json'), '12345');
      await writeFile(join(root, 'desktop-status-pending', 'event.json'), '{}');
      expect(await historyStorageInventory(root, async () => {})).toMatchObject({ bytes: 10, files: 3 });
      await mkdir(join(root, 'desktop-pending', 'unexpected-nested'));
      await expect(historyStorageInventory(root, async () => {})).rejects.toThrow();
      await rm(join(root, 'desktop-pending', 'unexpected-nested'), { recursive: true });
      await expect(
        historyStorageInventory(root, async () => {
          throw new Error('account revoked');
        }),
      ).rejects.toThrow('account revoked');
      await symlink(join(directory, 'runtime'), join(root, 'redirect'));
      await expect(historyStorageInventory(root, async () => {})).rejects.toThrow();
      const oversized = join(directory, 'oversized');
      await mkdir(oversized);
      // Bounded fixture creation; streaming counts beyond the former listing cap.
      for (let start = 0; start < 4097; start += 64) {
        await Promise.all(Array.from({ length: Math.min(64, 4097 - start) }, (_, index) => writeFile(join(oversized, `fixture-${start + index}`), '')));
      }
      expect(await historyStorageInventory(oversized, async () => {})).toMatchObject({ files: 4097, bytes: 0 });
    } finally {
      if (previous === undefined) delete host.resourcesPath;
      else host.resourcesPath = previous;
      await rm(directory, { recursive: true, force: true });
    }
  },
);

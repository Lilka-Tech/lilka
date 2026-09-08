import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { access, copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HistoryPrivateStorageService, HistoryStorageBusyError } from '@/server/lilka/memories/domain/services/history-private-storage.service';

it.skipIf(!process.env.LILKA_CHECKPOINT_NATIVE_BINARY || !process.env.LILKA_NATIVE_LOCK_TEST_BINARY)(
  'maps actual interprocess lock contention and writes only after the holder exits',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lilka-native-busy-'));
    const host = process as NodeJS.Process & { resourcesPath?: string };
    const previous = host.resourcesPath,
      previousData = process.env.LILKA_DATA_DIR;
    let child: ReturnType<typeof Bun.spawn> | undefined;
    try {
      await mkdir(join(directory, 'runtime/native'), { recursive: true });
      await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY!, join(directory, 'runtime/native/harness-fs.node'));
      host.resourcesPath = directory;
      process.env.LILKA_DATA_DIR = directory;
      const owner = crypto.randomUUID(),
        root = join(directory, 'computer-history', owner);
      await mkdir(root, { recursive: true, mode: 0o700 });
      child = Bun.spawn([process.env.LILKA_NATIVE_LOCK_TEST_BINARY!, '--exact', 'git_tests::history_lock_child_fixture', '--nocapture'], {
        env: { ...process.env, LILKA_NATIVE_LOCK_FIXTURE: root },
        stdout: 'ignore',
        stderr: 'ignore',
      });
      const deadline = Date.now() + 5000;
      for (;;) {
        if (
          await access(join(root, 'ready')).then(
            () => true,
            () => false,
          )
        )
          break;
        if (Date.now() >= deadline || child.exitCode !== null) throw new Error('Native lock fixture failed to become ready');
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const files = new HistoryPrivateStorageService(),
        name = `${crypto.randomUUID()}.events.json`;
      await expect(files.write(owner, name, {}, 1024)).rejects.toBeInstanceOf(HistoryStorageBusyError);
      await expect(access(join(root, name))).rejects.toThrow();
      const independentOwner = crypto.randomUUID();
      await files.write(independentOwner, name, { independent: true }, 1024);
      expect(await files.read(independentOwner, name)).toEqual({ independent: true });
      await expect(files.write(owner, name, {}, 1024)).rejects.toBeInstanceOf(HistoryStorageBusyError);
      child.kill('SIGKILL');
      await child.exited;
      await files.write(owner, name, {}, 1024);
      expect(await files.read(owner, name)).toEqual({});
      await access(join(root, '.history-quota.lock'));
    } finally {
      if (child && child.exitCode === null) child.kill('SIGKILL');
      if (child) await child.exited;
      if (previous === undefined) delete host.resourcesPath;
      else host.resourcesPath = previous;
      if (previousData === undefined) delete process.env.LILKA_DATA_DIR;
      else process.env.LILKA_DATA_DIR = previousData;
      await rm(directory, { recursive: true, force: true });
    }
  },
  10000,
);

import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HistoryStatusOutbox } from '@/client/lilka/electron/history-status-outbox';

it('retains diagnostic identity across restart and sends only current device consent', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-status-outbox-'));
  const host = process as NodeJS.Process & { resourcesPath?: string },
    previous = host.resourcesPath;
  try {
    if (process.env.LILKA_CHECKPOINT_NATIVE_BINARY) {
      await mkdir(join(directory, 'runtime/native'), { recursive: true });
      await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY, join(directory, 'runtime/native/harness-fs.node'));
      host.resourcesPath = directory;
    }
    const owner = randomUUID(),
      deviceId = randomUUID();
    const event = {
      id: randomUUID(),
      deviceId,
      sessionId: randomUUID(),
      policyVersion: 1,
      observedAt: new Date().toISOString(),
      state: 'unavailable' as const,
    };
    const outbox = new HistoryStatusOutbox(directory);
    const denied = await outbox.stage(owner, event, 1000, 1).then(
      () => null,
      (error) => error,
    );
    expect(denied.code).toBe('HISTORY_STORAGE_CAPACITY');
    expect(await readdir(join(directory, 'computer-history', owner, 'desktop-status-pending'))).toEqual([]);
    await outbox.stage(owner, event, 1000);
    await outbox.stage(owner, event, 2000);
    await expect(outbox.stage(owner, { ...event, state: 'paused' })).rejects.toThrow('identity conflict');
    const restarted = new HistoryStatusOutbox(directory);
    const lock = join(directory, 'computer-history', owner, '.history-quota.lock');
    const artifact = join(directory, 'computer-history', owner, 'desktop-status-pending', `${event.id}.status.json`);
    const original = await readFile(artifact, 'utf8');
    await writeFile(lock, 'invalid');
    await expect(restarted.stage(owner, event, 3000)).rejects.toThrow('Invalid history lock file');
    await writeFile(lock, '');
    await restarted.stage(owner, event, 4000, 0);
    expect(await readFile(artifact, 'utf8')).toBe(original);
    expect(JSON.parse(original).stagedAt).toBe(1000);
    let calls = 0;
    const lose = async (actual: typeof event) => {
      calls++;
      expect(actual).toEqual(event);
      return null;
    };
    await restarted.drain(owner, randomUUID(), 1, lose as any);
    await restarted.drain(owner, deviceId, 2, lose as any);
    expect(calls).toBe(0);
    await restarted.drain(owner, deviceId, 1, lose as any);
    const root = join(directory, 'computer-history', owner, 'desktop-status-pending');
    expect(await readdir(root)).toEqual([`${event.id}.status.json`]);
    await restarted.drain(owner, deviceId, 1, async (actual) => ({ id: actual.id }));
    expect(await readdir(root)).toEqual([]);
    await restarted.stage(owner, event, 1000);
    await restarted.expire(owner, 1, 86_401_000);
    expect(await readdir(root)).toEqual([]);
  } finally {
    if (previous === undefined) delete host.resourcesPath;
    else host.resourcesPath = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

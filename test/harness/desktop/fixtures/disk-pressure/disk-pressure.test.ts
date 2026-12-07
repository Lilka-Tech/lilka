import { expect, it } from 'bun:test';
import { lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createPrivateDiskPressure, validateDiskPressureSize } from './index.mjs';

it('rejects unapproved image sizes', async () => {
  expect(() => validateDiskPressureSize(31)).toThrow('SIZE_NOT_APPROVED');
  expect(() => validateDiskPressureSize(1024)).toThrow('SIZE_NOT_APPROVED');
  expect(validateDiskPressureSize(32)).toBe(32);
  expect(validateDiskPressureSize(512)).toBe(512);
});
const actual = process.platform === 'darwin' && process.env.LILKA_TEST_PRIVATE_DISK_PRESSURE === '1';
(actual ? it : it.skip)(
  '32MiB private HFS volume reaches actual ENOSPC and releases capacity before owned detach',
  async () => {
    const { createHarnessEnvironment } = await import('../../runner/environment.mjs');
    const environment = await createHarnessEnvironment();
    const fixture = await createPrivateDiskPressure({
      imageMiB: 32,
      environment,
    });
    let cleanup;
    try {
      expect(fixture.mountpoint).toBe(await realpath(fixture.mountpoint));
      expect(fixture.mountpoint.startsWith(environment.paths.data + path.sep)).toBe(true);
      expect(environment.env.LILKA_DATABASE_PATH).toBe(path.join(fixture.mountpoint, 'lilka.db'));
      expect(fixture.environment.paths.artifacts.startsWith(fixture.mountpoint + path.sep)).toBe(false);
      await expect(environment.cleanup()).rejects.toThrow('DETACH_REQUIRED');
      const before = await fixture.capacity();
      expect(before.totalBytes).toBeLessThanOrEqual(32 * 1024 * 1024);
      expect(before.totalBytes).toBeGreaterThan(30 * 1024 * 1024);
      await writeFile(path.join(fixture.environment.paths.artifacts, 'private-proof.txt'), 'PRIVATE_VOLUME_ONLY');
      const filled = await fixture.fill({
        leaveFreeBytes: 0,
        untilEnospc: true,
      });
      expect(filled.proof.enospcObserved).toBe(true);
      expect(filled.proof.after.freeBytes).toBeLessThan(1024 * 1024);
      const freed = await filled.release();
      expect(freed.freeBytes).toBeGreaterThan(16 * 1024 * 1024);
      await expect(
        fixture.close({
          exitConfirmedProof: {
            runId: fixture.environment.runId,
            remainingOwned: 1,
          },
        }),
      ).rejects.toThrow('PROCESSES_NOT_STOPPED');
      expect((await lstat(fixture.imagePath)).isFile()).toBe(true);
      expect((await fixture.capacity()).freeBytes).toBeGreaterThan(0);
      cleanup = await fixture.close({
        exitConfirmedProof: {
          runId: fixture.environment.runId,
          remainingOwned: 0,
          scope: 'no-app-or-model-ever-launched',
        },
      });
      expect(cleanup.detached).toBe(true);
      expect(cleanup.imageRemoved).toBe(true);
      expect(await readFile(path.join(environment.paths.artifacts, 'private-proof.txt'), 'utf8')).toBe('PRIVATE_VOLUME_ONLY');
      await expect(lstat(fixture.imagePath)).rejects.toThrow();
    } finally {
      if (!cleanup)
        await fixture.close({
          exitConfirmedProof: {
            runId: fixture.environment.runId,
            remainingOwned: 0,
            scope: 'no-app-or-model-ever-launched',
          },
        });
      await environment.cleanup({ preserveArtifacts: true });
    }
  },
  90000,
);
(actual ? it : it.skip)(
  'controlled reserve and pre-aborted fill stay inside the DB-only volume',
  async () => {
    const { createHarnessEnvironment } = await import('../../runner/environment.mjs');
    const environment = await createHarnessEnvironment(),
      fixture = await createPrivateDiskPressure({ environment, imageMiB: 32 });
    let cleanup;
    try {
      const controller = new AbortController();
      controller.abort(Error('EXPLICIT_FIXTURE_ABORT'));
      await expect(fixture.fill({ signal: controller.signal })).rejects.toThrow('EXPLICIT_FIXTURE_ABORT');
      const filled = await fixture.fill({ leaveFreeBytes: 1024 * 1024 });
      expect(filled.proof.after.freeBytes).toBeLessThanOrEqual(2 * 1024 * 1024);
      expect(filled.proof.after.freeBytes).toBeGreaterThan(512 * 1024);
      expect(filled.proof.enospcObserved).toBe(false);
      await filled.release();
      cleanup = await fixture.close({
        exitConfirmedProof: {
          runId: environment.runId,
          remainingOwned: 0,
          scope: 'no-processes-created',
        },
      });
      expect(cleanup.detached).toBe(true);
      const receipt = JSON.parse(await readFile(fixture.receiptPath, 'utf8'));
      expect(receipt.fill.enospcObserved).toBe(false);
      expect(receipt.imageRemoved).toBe(true);
      expect(environment.env.LILKA_DATABASE_PATH).toBe(path.join(environment.paths.data, 'lilka.db'));
    } finally {
      if (!cleanup)
        await fixture.close({
          exitConfirmedProof: {
            runId: environment.runId,
            remainingOwned: 0,
            scope: 'no-processes-created',
          },
        });
      await environment.cleanup({ preserveArtifacts: true });
    }
  },
  90000,
);
it('uncertain attach outcome keeps the cleanup fence closed even after repeated absent inventories', async () => {
  const { createAttachmentFence, reconcileFailedAttachment } = await import('./attachment-state.mjs');
  const fence = createAttachmentFence();
  fence.begin();
  let inspected = 0;
  await expect(
    reconcileFailedAttachment({
      imagePath: '/private/owned/fixture.dmg',
      mountpoint: '/private/owned/mount',
      inspect: async () => {
        inspected++;
        return { images: [] };
      },
      pause: async () => {},
    }),
  ).rejects.toThrow('OUTCOME_UNCERTAIN');
  expect(inspected).toBe(3);
  expect(fence.snapshot()).toBe('uncertain');
  expect(() => fence.assertCanCleanup()).toThrow('DETACH_REQUIRED');
  fence.confirmAttached();
  expect(() => fence.assertCanCleanup()).toThrow('DETACH_REQUIRED');
  fence.confirmDetached();
  expect(() => fence.assertCanCleanup()).not.toThrow();
});
it('attach reconciliation waits for exact owned image and never authorizes another image device', async () => {
  const { reconcileFailedAttachment } = await import('./attachment-state.mjs');
  let count = 0;
  const imagePath = '/private/owned/fixture.dmg',
    mountpoint = '/private/owned/mount';
  const proof = await reconcileFailedAttachment({
    imagePath,
    mountpoint,
    inspect: async () =>
      ++count === 1
        ? {
            images: [
              {
                'image-path': '/private/other.dmg',
                'system-entities': [{ 'dev-entry': '/dev/disk9', 'mount-point': mountpoint }],
              },
            ],
          }
        : {
            images: [
              {
                'image-path': imagePath,
                'system-entities': [{ 'dev-entry': '/dev/disk4s1', 'mount-point': mountpoint }],
              },
            ],
          },
    pause: async () => {},
  });
  expect(count).toBe(2);
  expect(proof).toMatchObject({
    device: '/dev/disk4s1',
    target: mountpoint,
    proof: 'exact-owned-image-path',
  });
  await expect(
    reconcileFailedAttachment({
      imagePath,
      mountpoint,
      inspect: async () => ({
        images: [
          {
            'image-path': '/private/other.dmg',
            'system-entities': [{ 'dev-entry': '/dev/disk9', 'mount-point': mountpoint }],
          },
        ],
      }),
      pause: async () => {},
    }),
  ).rejects.toThrow('OUTCOME_UNCERTAIN');
});

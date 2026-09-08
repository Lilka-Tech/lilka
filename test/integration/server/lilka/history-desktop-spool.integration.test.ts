import { afterAll, beforeAll, expect, it } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HistoryDesktopSpool } from '@/client/lilka/electron/history-desktop-spool';
import { harnessNativeCandidates } from '@/server/lilka/harness/domain/services/harness-native-filesystem';
import type { CapturedHistory } from '@/server/shared/schemas/history-capture.schema';
import { CapturedHistorySchema } from '@/server/shared/schemas/history-capture.schema';

const host = process as NodeJS.Process & { resourcesPath?: string },
  previousResources = host.resourcesPath;
let nativeDirectory: string | undefined;
beforeAll(async () => {
  if (!process.env.LILKA_CHECKPOINT_NATIVE_BINARY) return;
  nativeDirectory = await mkdtemp(join(tmpdir(), 'lilka-spool-native-'));
  await mkdir(join(nativeDirectory, 'runtime/native'), { recursive: true });
  await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY, join(nativeDirectory, 'runtime/native/harness-fs.node'));
  host.resourcesPath = nativeDirectory;
});
afterAll(async () => {
  if (previousResources === undefined) delete host.resourcesPath;
  else host.resourcesPath = previousResources;
  if (nativeDirectory) await rm(nativeDirectory, { recursive: true, force: true });
});

it('revalidates native publication for identical retries instead of trusting existing bytes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-spool-retry-lock-'));
  try {
    const owner = randomUUID(),
      spool = new HistoryDesktopSpool(directory);
    const event = CapturedHistorySchema.parse({
      deviceId: randomUUID(),
      policyVersion: 1,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date().toISOString(),
      localDate: '2026-09-08',
      appId: 'fixture',
      title: 'Synthetic',
      text: 'Synthetic evidence',
      accessibilityAvailable: true,
    });
    await spool.stage(owner, event);
    const lock = join(directory, 'computer-history', owner, '.history-quota.lock');
    // An invalid lock must be observed even when every artifact already exists.
    await writeFile(lock, 'invalid');
    await expect(new HistoryDesktopSpool(directory).stage(owner, event)).rejects.toThrow('Invalid history lock file');
    await writeFile(lock, '');
    await spool.stage(owner, event, 0); // Identical publication needs no new capacity.
    expect(await spool.recover(owner, event.deviceId, 1)).toEqual([event]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('keeps receipt-refused captures unpublished and resumes identical artifacts after restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-spool-receipt-quota-'));
  try {
    const owner = randomUUID(),
      spool = new HistoryDesktopSpool(directory);
    const event = CapturedHistorySchema.parse({
      deviceId: randomUUID(),
      policyVersion: 1,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date().toISOString(),
      localDate: '2026-09-08',
      appId: 'fixture',
      title: 'Synthetic',
      text: 'Synthetic evidence',
      accessibilityAvailable: true,
      screenshot: { mimeType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jF3sAAAAASUVORK5CYII=' },
    });
    const { screenshot, ...text } = event;
    const partialBudget = Buffer.byteLength(JSON.stringify(text)) + Buffer.byteLength(JSON.stringify(screenshot));
    await expect(spool.stage(owner, event, partialBudget)).rejects.toMatchObject({ code: 'HISTORY_STORAGE_CAPACITY' });
    const root = join(directory, 'computer-history', owner, 'desktop-pending');
    const names = (await readdir(root)).sort();
    expect(names).toEqual([`${event.sessionId}-0.events.json`, `${event.sessionId}-0.image.json`]);
    const original = await Promise.all(names.map((name) => readFile(join(root, name), 'utf8')));
    const restarted = new HistoryDesktopSpool(directory);
    expect(await restarted.recover(owner, event.deviceId, 1)).toEqual([]);
    await expect(restarted.stage(owner, event, partialBudget)).rejects.toMatchObject({ code: 'HISTORY_STORAGE_CAPACITY' });
    expect(await Promise.all(names.map((name) => readFile(join(root, name), 'utf8')))).toEqual(original);
    await restarted.stage(owner, event, partialBudget + 1024);
    expect(await restarted.recover(owner, event.deviceId, 1)).toEqual([event]);
    expect(await readdir(root)).toHaveLength(3);
    expect(await Promise.all(names.map((name) => readFile(join(root, name), 'utf8')))).toEqual(original);
    await restarted.acknowledge(owner, event);
    expect(await readdir(root)).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('continues offline retention for another owner after a malformed saved policy', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-spool-owner-retention-'));
  try {
    const spool = new HistoryDesktopSpool(directory),
      broken = randomUUID(),
      valid = randomUUID();
    for (const owner of [broken, valid]) await spool.saveRetentionPolicy(owner, { screenshotDays: 7, textDays: 30 });
    await writeFile(join(directory, 'computer-history', broken, 'desktop-retention.json'), '{invalid');
    const event = CapturedHistorySchema.parse({
      deviceId: randomUUID(),
      policyVersion: 1,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date(Date.now() - 31 * 86400000).toISOString(),
      localDate: '2026-08-08',
      appId: 'fixture',
      title: 'Synthetic',
      text: 'Old synthetic event',
      accessibilityAvailable: true,
    });
    await spool.stage(valid, event);
    await expect(spool.expireOffline()).rejects.toThrow('partially pending');
    expect(await spool.recover(valid, event.deviceId, event.policyVersion)).toEqual([]);
    expect(await readFile(join(directory, 'computer-history', broken, 'desktop-retention.json'), 'utf8')).toBe('{invalid');
    await spool.saveRetentionPolicy(broken, { screenshotDays: 7, textDays: 30 });
    expect(await spool.expireOffline()).toBe(0);
    const redirectedOwner = randomUUID();
    const outside = new HistoryDesktopSpool(join(directory, 'outside'));
    await outside.saveRetentionPolicy(redirectedOwner, { screenshotDays: 7, textDays: 30 });
    await outside.stage(redirectedOwner, event);
    await symlink(join(directory, 'outside', 'computer-history', redirectedOwner), join(directory, 'computer-history', redirectedOwner), 'dir');
    await spool.stage(valid, { ...event, sequence: 1 });
    await expect(spool.expireOffline()).rejects.toThrow('partially pending');
    expect(await spool.recover(valid, event.deviceId, 1)).toEqual([]);
    expect(await outside.recover(redirectedOwner, event.deviceId, 1)).toEqual([event]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('serializes competing admissions across spool instances without poisoning retries', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-spool-competing-'));
  try {
    const owner = randomUUID(),
      first = new HistoryDesktopSpool(directory, 16000),
      second = new HistoryDesktopSpool(directory, 16000);
    const event = CapturedHistorySchema.parse({
      deviceId: randomUUID(),
      policyVersion: 1,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date().toISOString(),
      localDate: '2026-09-08',
      appId: 'fixture',
      title: 'Synthetic',
      text: 'x'.repeat(6000),
      accessibilityAvailable: true,
    });
    const next = { ...event, sequence: 1 };
    const results = await Promise.allSettled([first.stage(owner, event), second.stage(owner, next)]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(await second.recover(owner, event.deviceId, 1)).toEqual([event]);
    await first.acknowledge(owner, event);
    await second.stage(owner, next);
    expect(await first.recover(owner, event.deviceId, 1)).toEqual([next]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('bounds serialized payloads waiting for staging and releases reservations after completion', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-spool-queue-budget-'));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pending: Promise<void>[] = [];
  try {
    const owner = randomUUID(),
      spool = new HistoryDesktopSpool(directory, 16000);
    (spool as any).stageSerial = async () => gate;
    const event = CapturedHistorySchema.parse({
      deviceId: randomUUID(),
      policyVersion: 1,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date().toISOString(),
      localDate: '2026-09-08',
      appId: 'fixture',
      title: 'Synthetic',
      text: 'x'.repeat(6000),
      accessibilityAvailable: true,
    });
    pending.push(spool.stage(owner, event), spool.stage(owner, { ...event, sequence: 1 }));
    await expect(spool.stage(owner, { ...event, sequence: 2 })).rejects.toThrow('staging storage budget');
    release();
    await Promise.all(pending);
    await spool.stage(owner, { ...event, sequence: 2 });
    (spool as any).stageSerial = async () => {
      throw new Error('Synthetic filesystem failure');
    };
    const failed = await Promise.allSettled([spool.stage(owner, event), spool.stage(owner, { ...event, sequence: 1 })]);
    expect(failed.map((result) => result.status)).toEqual(['rejected', 'rejected']);
    (spool as any).stageSerial = async () => {};
    const retried = await Promise.allSettled([spool.stage(owner, event), spool.stage(owner, { ...event, sequence: 1 })]);
    expect(retried.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await readdir(directory)).toEqual([]);
  } finally {
    release();
    await Promise.allSettled(pending);
    await rm(directory, { recursive: true, force: true });
  }
});

it('counts owner-root server artifacts against desktop capture admission', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-spool-owner-quota-'));
  try {
    const owner = randomUUID(),
      root = join(directory, 'computer-history', owner);
    await mkdir(root, { recursive: true, mode: 0o700 });
    await writeFile(join(root, 'server.events.json'), 'x'.repeat(1024), { mode: 0o600 });
    const event = CapturedHistorySchema.parse({
      deviceId: randomUUID(),
      policyVersion: 1,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date().toISOString(),
      localDate: '2026-09-08',
      appId: 'fixture',
      title: 'Synthetic',
      text: 'Synthetic capture',
      accessibilityAvailable: true,
    });
    const spool = new HistoryDesktopSpool(directory);
    const error = await spool.stage(owner, event, 1024).then(
      () => null,
      (error) => error,
    );
    expect(error?.code).toBe('HISTORY_STORAGE_CAPACITY');
    expect(await spool.recover(owner, event.deviceId, 1)).toEqual([]);
    expect(await readFile(join(root, 'server.events.json'), 'utf8')).toBe('x'.repeat(1024));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('expires old pending captures after the admission quota is reduced', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-spool-quota-reduction-'));
  try {
    const principal = randomUUID(),
      now = Date.now();
    const event = CapturedHistorySchema.parse({
      deviceId: randomUUID(),
      policyVersion: 1,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date(now - 31 * 86400000).toISOString(),
      localDate: '2026-08-08',
      appId: 'fixture',
      title: 'Synthetic',
      text: 'x'.repeat(6000),
      accessibilityAvailable: true,
    });
    await new HistoryDesktopSpool(directory).stage(principal, event);
    const reduced = new HistoryDesktopSpool(directory, 4096);
    await expect(reduced.stage(principal, { ...event, sequence: 1 })).rejects.toThrow('storage budget');
    expect(await reduced.expire(principal, { screenshotDays: 7, textDays: 30 }, now)).toBe(1);
    expect(await readdir(join(directory, 'computer-history', principal, 'desktop-pending'))).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('bounds receipt reads independently of the aggregate outbox quota without deleting evidence', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-spool-read-limit-'));
  try {
    const principal = randomUUID();
    const event = CapturedHistorySchema.parse({
      deviceId: randomUUID(),
      policyVersion: 1,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date().toISOString(),
      localDate: '2026-09-07',
      appId: 'fixture',
      title: 'Synthetic',
      text: 'Retained',
      accessibilityAvailable: true,
    });
    const spool = new HistoryDesktopSpool(directory);
    await spool.stage(principal, event);
    const root = join(directory, 'computer-history', principal, 'desktop-pending');
    const path = join(root, `${event.sessionId}-0.receipt.json`);
    const original = await readFile(path, 'utf8');
    // Valid JSON with padding is still too large for a receipt, but below the outbox quota.
    await writeFile(path, original + ' '.repeat(1024));
    await expect(spool.recover(principal, event.deviceId, 1)).rejects.toThrow();
    await expect(spool.expire(principal, { screenshotDays: 7, textDays: 30 })).rejects.toThrow();
    expect(await readFile(join(root, `${event.sessionId}-0.events.json`), 'utf8')).toContain('Retained');
    await writeFile(path, original);
    expect(await spool.recover(principal, event.deviceId, 1)).toEqual([event]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('expires pending images before text, preserves receipt identity and prunes revoked generations without replay', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-spool-retention-'));
  try {
    const principal = randomUUID();
    const now = Date.now();
    const event = CapturedHistorySchema.parse({
      deviceId: randomUUID(),
      policyVersion: 1,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date(now - 8 * 86_400_000).toISOString(),
      localDate: '2026-09-07',
      appId: 'fixture',
      title: 'Synthetic',
      text: 'Retained text',
      accessibilityAvailable: true,
      screenshot: { mimeType: 'image/png', data: 'iVBORw0KGgo=' },
    });
    const spool = new HistoryDesktopSpool(directory);
    await spool.stage(principal, event);
    const root = join(directory, 'computer-history', principal, 'desktop-pending');
    expect(await spool.expire(principal, { screenshotDays: 7, textDays: 30 }, now)).toBe(1);
    expect((await readdir(root)).some((name) => name.endsWith('.image.json'))).toBe(false);
    const { screenshot, ...text } = event;
    expect(await spool.recover(principal, event.deviceId, 1)).toEqual([text]);
    expect(await spool.expiredImageHash(principal, event)).toBe(createHash('sha256').update(JSON.stringify(event)).digest('hex'));
    expect(await spool.recover(principal, event.deviceId, 2)).toEqual([]);
    await expect(spool.stage(principal, event)).rejects.toThrow('expired');
    // A crash after marker publication but before unlink must not restore imagery.
    await writeFile(join(root, `${event.sessionId}-0.image.json`), JSON.stringify(screenshot));
    await spool.expire(principal, { screenshotDays: 7, textDays: 30 }, now);
    expect((await readdir(root)).some((name) => name.endsWith('.image.json'))).toBe(false);
    await spool.expire(principal, { screenshotDays: 7, textDays: 30 }, now + 23 * 86_400_000);
    expect(await readdir(root)).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('resolves the desktop addon from the packaged runtime resources as well as the standalone server layout', () => {
  const resources = join(tmpdir(), 'Lilka.app', 'Contents', 'Resources');
  expect(harnessNativeCandidates(join(tmpdir(), 'Lilka.app', 'Contents', 'MacOS', 'Lilka'), '/fixture/module', resources)[0]).toBe(
    join(resources, 'runtime', 'native', 'harness-fs.node'),
  );
  expect(harnessNativeCandidates(join(resources, 'runtime', 'bin', 'bun'), '/fixture/module')[0]).toBe(join(resources, 'runtime', 'native', 'harness-fs.node'));
});

it('maintains saved retention after restart without capture consent or a server connection', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-spool-offline-'));
  try {
    const principal = randomUUID();
    const now = Date.now();
    const spool = new HistoryDesktopSpool(directory);
    const event = CapturedHistorySchema.parse({
      deviceId: randomUUID(),
      policyVersion: 1,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date(now - 31 * 86_400_000).toISOString(),
      localDate: '2026-09-07',
      appId: 'fixture',
      title: 'Synthetic',
      text: 'Expired',
      accessibilityAvailable: true,
    });
    await spool.stage(principal, event);
    await spool.saveRetentionPolicy(principal, { screenshotDays: 7, textDays: 30 });
    const policyPath = join(directory, 'computer-history', principal, 'desktop-retention.json');
    expect(JSON.parse(await readFile(policyPath, 'utf8'))).toEqual({ principalId: principal, screenshotDays: 7, textDays: 30 });
    const restarted = new HistoryDesktopSpool(directory);
    expect(await restarted.expireOffline(now)).toBe(1);
    expect(await restarted.recover(principal, event.deviceId, 1)).toEqual([]);
    await writeFile(policyPath, JSON.stringify({ principalId: randomUUID(), screenshotDays: 7, textDays: 30 }));
    await expect(restarted.expireOffline(now)).rejects.toThrow('partially pending');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('applies retention to private artifacts left before receipt publication without making them deliverable', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-spool-unpublished-'));
  try {
    const principal = randomUUID();
    const now = Date.now();
    const event = CapturedHistorySchema.parse({
      deviceId: randomUUID(),
      policyVersion: 1,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date(now - 8 * 86_400_000).toISOString(),
      localDate: '2026-09-07',
      appId: 'fixture',
      title: 'Synthetic',
      text: 'Unpublished',
      accessibilityAvailable: true,
      screenshot: { mimeType: 'image/png', data: 'iVBORw0KGgo=' },
    });
    const spool = new HistoryDesktopSpool(directory);
    await spool.stage(principal, event);
    const root = join(directory, 'computer-history', principal, 'desktop-pending');
    const key = `${event.sessionId}-0`;
    await rm(join(root, `${key}.receipt.json`));
    expect(await spool.expire(principal, { screenshotDays: 7, textDays: 30 }, now)).toBe(1);
    expect(await readdir(root)).toEqual([`${key}.events.json`]);
    expect(await spool.recover(principal, event.deviceId, 1)).toEqual([]);
    expect(await spool.expire(principal, { screenshotDays: 7, textDays: 30 }, now + 23 * 86_400_000)).toBe(1);
    expect(await readdir(root)).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('durably stages private text/images, recovers only matching consent and finishes interrupted acknowledgments', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-desktop-spool-'));
  try {
    const principal = randomUUID();
    const deviceId = randomUUID();
    const event: CapturedHistory = {
      deviceId,
      policyVersion: 1,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date().toISOString(),
      localDate: '2026-09-07',
      appId: 'fixture',
      title: 'Synthetic',
      text: 'Private synthetic evidence',
      accessibilityAvailable: true,
      screenshot: { mimeType: 'image/png', data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64') },
    };
    const spool = new HistoryDesktopSpool(directory);
    await spool.stage(principal, event);
    await spool.stage(principal, event);
    const root = join(directory, 'computer-history', principal, 'desktop-pending');
    const key = `${event.sessionId}-0`;
    expect(await readdir(root)).toHaveLength(3);
    if (process.platform !== 'win32') expect((await stat(root)).mode & 0o777).toBe(0o700);
    expect(await readFile(join(root, `${key}.events.json`), 'utf8')).not.toContain(event.screenshot!.data);
    const restarted = new HistoryDesktopSpool(directory);
    expect(await restarted.recover(principal, deviceId, 1)).toEqual([event]);
    expect(await restarted.recover(principal, deviceId, 2)).toEqual([]);
    expect(await restarted.recover(randomUUID(), deviceId, 1)).toEqual([]);
    expect(await readdir(root)).toHaveLength(3);
    await expect(spool.stage(principal, { ...event, text: 'Conflicting evidence' })).rejects.toThrow('identity conflict');
    // Simulate interruption before receipt publication, then finish the same write.
    await rm(join(root, `${key}.receipt.json`));
    expect(await restarted.recover(principal, deviceId, 1)).toEqual([]);
    await spool.stage(principal, event);
    expect(await restarted.recover(principal, deviceId, 1)).toEqual([event]);
    // The acknowledgment marker is written before any private artifact is unlinked.
    await writeFile(join(root, `${key}.acked.json`), '{}', { mode: 0o600 });
    expect(await restarted.recover(principal, deviceId, 1)).toEqual([]);
    expect(await readdir(root)).toEqual([]);
    await restarted.stage(principal, event);
    await restarted.acknowledge(principal, event);
    expect(await readdir(root)).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('rejects corrupted evidence and bounded-storage overflow without erasing existing pending captures', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-desktop-spool-'));
  try {
    const principal = randomUUID();
    const deviceId = randomUUID();
    const event: CapturedHistory = {
      deviceId,
      policyVersion: 1,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date().toISOString(),
      localDate: '2026-09-07',
      appId: 'fixture',
      title: 'Synthetic',
      text: 'Evidence',
      accessibilityAvailable: true,
    };
    const spool = new HistoryDesktopSpool(directory);
    await spool.stage(principal, event);
    const root = join(directory, 'computer-history', principal, 'desktop-pending');
    await expect(new HistoryDesktopSpool(directory, 4096).stage(principal, { ...event, sequence: 1 })).rejects.toThrow('storage budget');
    expect(await readdir(root)).toHaveLength(2);
    await writeFile(join(root, `${event.sessionId}-0.events.json`), '{}');
    await expect(spool.recover(principal, deviceId, 1)).rejects.toThrow('integrity');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

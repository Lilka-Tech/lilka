import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, realpath, stat, statfs, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createAttachmentFence, reconcileFailedAttachment } from './attachment-state.mjs';

const MiB = 1024 * 1024;
export function validateDiskPressureSize(imageMiB) {
  if (![32, 512].includes(imageMiB)) throw Error('PRIVATE_DISK_SIZE_NOT_APPROVED');
  return imageMiB;
}
function within(root, candidate) {
  const rel = path.relative(root, candidate);
  return !!rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}
async function command(args, { signal, input, timeoutMs = 45000 } = {}) {
  if (signal?.aborted) {
    const error = Error('PRIVATE_DISK_COMMAND_ABORTED_BEFORE_START', {
      cause: signal.reason,
    });
    error.commandStarted = false;
    throw error;
  }
  let out = [],
    err = [],
    bytes = 0,
    timedOut = false,
    aborted = false,
    overflow = false;
  const child = spawn(args[0], args.slice(1), {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      LANG: 'en_US.UTF-8',
      LC_ALL: 'en_US.UTF-8',
    },
  });
  let commandStarted = child.pid !== undefined;
  child.once('spawn', () => {
    commandStarted = true;
  });
  let force;
  const stop = () => {
    try {
      child.kill('SIGTERM');
    } catch {}
    force ??= setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
    }, 1000);
  };
  const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs),
    onAbort = () => {
      aborted = true;
      stop();
    };
  signal?.addEventListener('abort', onAbort, { once: true });
  for (const [stream, target] of [
    [child.stdout, out],
    [child.stderr, err],
  ])
    stream.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > MiB) {
        overflow = true;
        stop();
      } else target.push(chunk);
    });
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  try {
    const result = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    });
    const stdout = Buffer.concat(out),
      stderr = Buffer.concat(err).toString('utf8').slice(-4096);
    if (timedOut || aborted || overflow || result.code !== 0) {
      const error = Error(
        `PRIVATE_DISK_COMMAND_FAILED:${path.basename(args[0])}:${result.code}:${timedOut ? 'timeout' : aborted ? 'aborted' : overflow ? 'output-limit' : stderr}`,
      );
      error.code = result.code;
      error.stdout = stdout;
      throw error;
    }
    return stdout;
  } catch (error) {
    error.commandStarted = commandStarted;
    throw error;
  } finally {
    clearTimeout(timer);
    clearTimeout(force);
    signal?.removeEventListener('abort', onAbort);
  }
}
async function plist(args, options) {
  const bytes = await command(args, options);
  return JSON.parse(
    (
      await command(['/usr/bin/plutil', '-convert', 'json', '-o', '-', '-'], {
        input: bytes,
        timeoutMs: 5000,
      })
    ).toString(),
  );
}
/** Owned UDIF volume only. Parent orchestrator remains outside the pressured filesystem. */
export async function configureDiskPressure({ environment, imageMiB = 512, signal } = {}) {
  if (process.platform !== 'darwin') throw Error('PRIVATE_DISK_UNSUPPORTED_PLATFORM');
  validateDiskPressureSize(imageMiB);
  signal?.throwIfAborted();
  if (!environment?.root || !environment?.paths || !environment?.env || !environment?.runId) throw Error('PRIVATE_DISK_HARNESS_ENVIRONMENT_REQUIRED');
  const environmentRoot = await realpath(environment.root),
    data = await realpath(environment.paths.data),
    tmp = await realpath(environment.paths.tmp);
  if (
    !/^[a-f0-9-]{36}$/i.test(environment.runId) ||
    environmentRoot !== environment.root ||
    data !== environment.paths.data ||
    tmp !== environment.paths.tmp ||
    !within(environmentRoot, data) ||
    !within(environmentRoot, tmp) ||
    environment.env.LILKA_DATA_DIR !== data ||
    environment.env.LILKA_HARNESS_RUN_ID !== environment.runId
  )
    throw Error('PRIVATE_DISK_ENVIRONMENT_IDENTITY');
  const backing = await statfs(tmp);
  if (Number(backing.bavail) * Number(backing.bsize) < (imageMiB + 1024) * MiB) throw Error('PRIVATE_DISK_BACKING_RESERVE_REQUIRED');
  const originalDatabasePath = path.join(data, 'lilka.db');
  if (environment.env.LILKA_DATABASE_PATH !== originalDatabasePath) throw Error('PRIVATE_DISK_FRESH_DEFAULT_DATABASE_REQUIRED');
  try {
    await lstat(originalDatabasePath);
    throw Error('PRIVATE_DISK_DATABASE_ALREADY_EXISTS');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const root = await realpath(await mkdtemp(path.join(tmp, 'owned-disk-image-'))),
    nonce = randomUUID(),
    imagePath = path.join(root, 'fixture.dmg'),
    mountpoint = path.join(data, `disk-pressure-db-${nonce}`),
    databasePath = path.join(mountpoint, 'lilka.db'),
    fillerPath = path.join(mountpoint, `owned-filler-${nonce}.bin`);
  await mkdir(mountpoint, { mode: 0o700 });
  const originalDevice = (await stat(mountpoint)).dev;
  let attached = false,
    detached = false,
    device,
    imageInode,
    volumeUUID,
    closing,
    fillHandle,
    fillPromise,
    released = false;
  let attachAttempted = false,
    detachTarget = mountpoint;
  const attachmentFence = createAttachmentFence();
  const originalCleanup = environment.cleanup.bind(environment);
  environment.cleanup = async (...args) => {
    attachmentFence.assertCanCleanup();
    return originalCleanup(...args);
  };
  const receipt = {
    kind: 'owned-private-HFS-pressure',
    nonce,
    root,
    imagePath,
    mountpoint,
    imageMiB,
    steps: [],
    attached: false,
    detached: false,
  };
  const receiptPath = path.join(environment.paths.artifacts, 'disk-pressure-receipt.json');
  const persist = async () => {
    const body = JSON.stringify(receipt, null, 2);
    await writeFile(path.join(root, 'receipt.json'), body, { mode: 0o600 });
    await writeFile(receiptPath, body, { mode: 0o600 });
  };
  async function imageIdentity() {
    const current = await lstat(imagePath);
    if (!current.isFile() || current.isSymbolicLink() || (imageInode !== undefined && current.ino !== imageInode))
      throw Error('PRIVATE_DISK_IMAGE_IDENTITY_CHANGED');
  }
  async function mountIdentity() {
    await imageIdentity();
    const info = await plist(['/usr/bin/hdiutil', 'info', '-plist']);
    const matches = (info.images ?? []).filter(
      (image) =>
        image['image-path'] === imagePath &&
        (image['system-entities'] ?? []).some((item) => item['mount-point'] === mountpoint && (!device || item['dev-entry'] === device)),
    );
    if (matches.length !== 1) throw Error('PRIVATE_DISK_MOUNT_IDENTITY_CHANGED');
    const disk = await plist(['/usr/sbin/diskutil', 'info', '-plist', mountpoint]);
    if (disk.MountPoint !== mountpoint || disk.DeviceNode !== device || disk.FilesystemType !== 'hfs' || (volumeUUID && disk.VolumeUUID !== volumeUUID))
      throw Error('PRIVATE_DISK_VOLUME_IDENTITY_CHANGED');
    return disk;
  }
  async function capacity() {
    if (!attached || detached) throw Error('PRIVATE_DISK_NOT_MOUNTED');
    if ((await stat(mountpoint)).dev === originalDevice) throw Error('PRIVATE_DISK_HOST_FILESYSTEM_REFUSED');
    const value = await statfs(mountpoint);
    return {
      totalBytes: Number(value.blocks) * Number(value.bsize),
      freeBytes: Number(value.bavail) * Number(value.bsize),
      blockBytes: Number(value.bsize),
      device,
      volumeUUID,
    };
  }
  async function release() {
    if (fillPromise) await fillPromise.catch(() => {});
    if (fillHandle) {
      await fillHandle.close();
      fillHandle = undefined;
    }
    if (!released) {
      try {
        const s = await lstat(fillerPath);
        if (!s.isFile() || s.isSymbolicLink()) throw Error('PRIVATE_DISK_FILLER_IDENTITY_CHANGED');
        await unlink(fillerPath);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      released = true;
    }
    const current = await capacity();
    receipt.releasedCapacity = current;
    await persist();
    return current;
  }
  async function fill({ leaveFreeBytes = MiB, signal: fillSignal = signal, untilEnospc = false } = {}) {
    fillSignal?.throwIfAborted();
    if (fillPromise) throw Error('PRIVATE_DISK_FILL_ALREADY_STARTED');
    if (!Number.isSafeInteger(leaveFreeBytes) || leaveFreeBytes < 0 || leaveFreeBytes > 8 * MiB || (!untilEnospc && leaveFreeBytes < MiB))
      throw Error('PRIVATE_DISK_RESERVE_INVALID');
    await mountIdentity();
    const before = await capacity();
    if (before.totalBytes > imageMiB * MiB || before.totalBytes < (imageMiB - 2) * MiB) throw Error('PRIVATE_DISK_CAPACITY_MISMATCH');
    released = false;
    fillPromise = (async () => {
      const buffer = randomBytes(MiB);
      let writtenBytes = 0,
        enospc = false;
      fillHandle = await open(fillerPath, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
      try {
        for (let batch = 0; batch < imageMiB + 16; batch++) {
          fillSignal?.throwIfAborted();
          const available = await capacity();
          if (!untilEnospc && available.freeBytes <= leaveFreeBytes + available.blockBytes) break;
          const size = untilEnospc
            ? MiB
            : Math.min(MiB, Math.max(0, Math.floor((available.freeBytes - leaveFreeBytes) / available.blockBytes) * available.blockBytes));
          if (size <= 0) break;
          let offset = 0;
          while (offset < size) {
            try {
              const write = await fillHandle.write(buffer, offset, size - offset, null);
              if (!write.bytesWritten) throw Error('PRIVATE_DISK_ZERO_WRITE');
              offset += write.bytesWritten;
              writtenBytes += write.bytesWritten;
            } catch (error) {
              if (error.code === 'ENOSPC') {
                enospc = true;
                break;
              }
              throw error;
            }
          }
          try {
            await fillHandle.sync();
          } catch (error) {
            if (error.code === 'ENOSPC') enospc = true;
            else throw error;
          }
          if (enospc) break;
        }
        const after = await capacity();
        if (untilEnospc && !enospc) throw Error('PRIVATE_DISK_ENOSPC_NOT_OBSERVED');
        if (!untilEnospc && after.freeBytes > leaveFreeBytes + MiB) throw Error('PRIVATE_DISK_TARGET_NOT_REACHED');
        const proof = {
          before,
          after,
          writtenBytes,
          leaveFreeBytes,
          enospcObserved: enospc,
          fillerPath,
          scope: 'owned-image-only',
        };
        receipt.fill = proof;
        await persist();
        return { proof, release };
      } finally {
        await fillHandle?.close();
        fillHandle = undefined;
      }
    })();
    return fillPromise;
  }
  async function detach() {
    if (!attached || detached) return;
    await imageIdentity();
    const initial = await plist(['/usr/bin/hdiutil', 'info', '-plist']);
    if (!(initial.images ?? []).some((image) => image['image-path'] === imagePath)) {
      if ((await stat(mountpoint)).dev !== originalDevice) throw Error('PRIVATE_DISK_UNKNOWN_MOUNT_PRESENT');
    } else {
      await command(['/usr/bin/hdiutil', 'detach', detachTarget], {
        timeoutMs: 45000,
      });
      const info = await plist(['/usr/bin/hdiutil', 'info', '-plist']);
      if ((info.images ?? []).some((image) => image['image-path'] === imagePath)) throw Error('PRIVATE_DISK_STILL_ATTACHED');
      if ((await stat(mountpoint)).dev !== originalDevice) throw Error('PRIVATE_DISK_MOUNT_STILL_PRESENT');
    }
    detached = true;
    attachmentFence.confirmDetached();
    receipt.attachOutcome = 'detached';
    receipt.detached = true;
    await persist();
  }

  async function close({ exitConfirmedProof } = {}) {
    if (closing) return closing;
    closing = (async () => {
      if (exitConfirmedProof?.runId !== environment.runId || exitConfirmedProof.remainingOwned !== 0) throw Error('PRIVATE_DISK_OWNED_PROCESSES_NOT_STOPPED');
      if (fillPromise) await fillPromise.catch(() => {});
      if (fillHandle) {
        await fillHandle.close();
        fillHandle = undefined;
      }
      receipt.stopProof = {
        runId: exitConfirmedProof.runId,
        remainingOwned: 0,
        ...(typeof exitConfirmedProof.scope === 'string' ? { scope: exitConfirmedProof.scope.slice(0, 256) } : {}),
      };
      await persist();
      await detach();
      await imageIdentity();
      attachmentFence.assertCanCleanup();
      await unlink(imagePath);
      receipt.imageRemoved = true;
      environment.env.LILKA_DATABASE_PATH = originalDatabasePath;
      await persist();
      return { ...receipt };
    })().catch((error) => {
      closing = undefined;
      throw error;
    });
    return closing;
  }

  try {
    await command(
      [
        '/usr/bin/hdiutil',
        'create',
        '-size',
        `${imageMiB}m`,
        '-fs',
        'HFS+',
        '-volname',
        `LilkaFixture-${nonce.slice(0, 8)}`,
        '-type',
        'UDIF',
        '-nospotlight',
        imagePath,
      ],
      { signal },
    );
    imageInode = (await lstat(imagePath)).ino;
    const imageStat = await lstat(imagePath);
    receipt.imageMetadata = { inode: imageStat.ino, bytes: imageStat.size };
    await imageIdentity();
    receipt.steps.push('image-created');
    attachAttempted = true;
    attachmentFence.begin();
    receipt.attachOutcome = 'uncertain';
    const attachBytes = await command(['/usr/bin/hdiutil', 'attach', '-nobrowse', '-noautoopen', '-plist', '-mountpoint', mountpoint, imagePath], { signal });
    attached = true;
    attachmentFence.confirmAttached();
    receipt.attachOutcome = 'attached';
    receipt.attached = true;
    await persist();
    const data = JSON.parse(
      (
        await command(['/usr/bin/plutil', '-convert', 'json', '-o', '-', '-'], {
          input: attachBytes,
          timeoutMs: 5000,
        })
      ).toString(),
    );
    const entries = (data['system-entities'] ?? []).filter((item) => item['mount-point'] === mountpoint);
    if (entries.length !== 1) throw Error('PRIVATE_DISK_ATTACH_IDENTITY_UNCONFIRMED');
    device = entries[0]['dev-entry'];
    const disk = await mountIdentity();
    volumeUUID = disk.VolumeUUID;
    receipt.device = device;
    receipt.volumeUUID = volumeUUID;
    receipt.volumeMetadata = {
      filesystemType: disk.FilesystemType,
      volumeName: disk.VolumeName,
      volumeUUID,
      device: disk.DeviceNode,
      mountpoint: disk.MountPoint,
      totalBytes: disk.TotalSize,
    };
    receipt.initialCapacity = await capacity();
    environment.env.LILKA_DATABASE_PATH = databasePath;
    receipt.runId = environment.runId;
    receipt.databasePath = databasePath;
    await persist();
    return {
      root,
      imagePath,
      mountpoint,
      databasePath,
      environment,
      fill,
      release,
      capacity,
      close,
      receipt,
      receiptPath,
    };
  } catch (error) {
    receipt.failure = error.message;
    try {
      if (attachAttempted && !attached) {
        if (error.commandStarted === false) {
          attachmentFence.confirmNeverStarted();
          receipt.attachOutcome = 'not-started';
        } else {
          const recovered = await reconcileFailedAttachment({
            imagePath,
            mountpoint,
            inspect: () =>
              plist(['/usr/bin/hdiutil', 'info', '-plist'], {
                timeoutMs: 1000,
              }),
          });
          attached = true;
          device = recovered.device;
          detachTarget = recovered.target;
          attachmentFence.confirmAttached();
          receipt.attached = true;
          receipt.attachOutcome = 'attached-reconciled';
          receipt.attachReconciliation = recovered;
        }
      }

      if (attached) await detach();
      if (!attached || detached) {
        try {
          attachmentFence.assertCanCleanup();
          await imageIdentity();
          await unlink(imagePath);
        } catch (cleanup) {
          if (cleanup.code !== 'ENOENT') throw cleanup;
        }
        environment.env.LILKA_DATABASE_PATH = originalDatabasePath;
      }
    } catch (cleanupError) {
      await persist();
      throw new AggregateError([error, cleanupError], `PRIVATE_DISK_SETUP_CLEANUP_INCOMPLETE:${root}`);
    }
    await persist();
    throw error;
  }
}

export const configure = configureDiskPressure;
export const createPrivateDiskPressure = configureDiskPressure;

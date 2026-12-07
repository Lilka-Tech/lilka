import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { chmod, lstat, mkdir, open, opendir, readlink, realpath, symlink } from 'node:fs/promises';
import path from 'node:path';
import { hiddenEnvironment, inside, LINUX_LIMITS, SYSTEM_READ_ROOTS } from './policy.mjs';
export async function writeSnapshotChunk(output, buffer, length) {
  let offset = 0;
  while (offset < length) {
    const written = await output.write(buffer, offset, length - offset);
    if (written.bytesWritten <= 0) throw Error('LINUX_SNAPSHOT_ZERO_WRITE');
    offset += written.bytesWritten;
  }
}
/** Copies directory entries, not a writable alias. Snapshot lives outside the app's writable root. */
export async function createLinuxReadView(policy, supportRoot) {
  const base = await realpath(supportRoot);
  if (inside(policy.root, base) || inside(base, policy.root)) throw Error('LINUX_SNAPSHOT_WRITE_ALIAS');
  const view = path.join(base, 'read-view');
  await mkdir(view, { mode: 0o700 });
  let files = 0,
    bytes = 0;
  const bindings = [],
    manifest = createHash('sha256');
  async function copy(source, target, depth = 0) {
    if (source.split(path.sep).some(hiddenEnvironment)) throw Error('LINUX_ENV_READ_ROOT');
    if (depth > 64) throw Error('LINUX_SNAPSHOT_DEPTH_LIMIT');
    const metadata = await lstat(source);
    if (++files > LINUX_LIMITS.maxFiles) throw Error('LINUX_SNAPSHOT_FILE_LIMIT');
    if (metadata.isSymbolicLink()) {
      const targetName = await readlink(source);
      if (path.resolve(path.dirname(source), targetName).split(path.sep).some(hiddenEnvironment)) throw Error('LINUX_SNAPSHOT_ENV_SYMLINK');
      const resolved = await realpath(source);
      if (resolved.split(path.sep).some(hiddenEnvironment)) throw Error('LINUX_SNAPSHOT_ENV_SYMLINK');
      if (![...policy.readRoots, ...SYSTEM_READ_ROOTS].some((root) => inside(root, resolved))) throw Error('LINUX_SNAPSHOT_SYMLINK_ESCAPE');
      await symlink(resolved, target);
      return;
    }
    if (metadata.isDirectory()) {
      await mkdir(target, { mode: 0o700 });
      for await (const entry of await opendir(source)) {
        const name = entry.name;
        if (hiddenEnvironment(name)) continue;
        await copy(path.join(source, name), path.join(target, name), depth + 1);
      }
      await chmod(target, 0o555);
      return;
    }
    if (!metadata.isFile() || metadata.size > LINUX_LIMITS.maxFileBytes || bytes + metadata.size > LINUX_LIMITS.maxBytes)
      throw Error('LINUX_SNAPSHOT_BYTE_OR_TYPE_LIMIT');
    const input = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW);
    let output;
    try {
      const before = await input.stat();
      if (before.ino !== metadata.ino || before.dev !== metadata.dev || !before.isFile()) throw Error('LINUX_SNAPSHOT_SOURCE_CHANGED');
      output = await open(target, 'wx+', metadata.mode & 0o111 ? 0o555 : 0o444);
      const buffer = Buffer.alloc(65536),
        sourceHash = createHash('sha256');
      let position = 0;
      for (;;) {
        const read = await input.read(buffer, 0, buffer.length, position);
        if (!read.bytesRead) break;
        position += read.bytesRead;
        if (position > LINUX_LIMITS.maxFileBytes || bytes + read.bytesRead > LINUX_LIMITS.maxBytes) throw Error('LINUX_SNAPSHOT_BYTE_LIMIT');
        sourceHash.update(buffer.subarray(0, read.bytesRead));
        await writeSnapshotChunk(output, buffer, read.bytesRead);
        bytes += read.bytesRead;
      }
      const after = await input.stat();
      if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || position !== before.size) throw Error('LINUX_SNAPSHOT_SOURCE_CHANGED');
      const targetHash = createHash('sha256');
      let verified = 0;
      for (;;) {
        const read = await output.read(buffer, 0, buffer.length, verified);
        if (!read.bytesRead) break;
        verified += read.bytesRead;
        targetHash.update(buffer.subarray(0, read.bytesRead));
      }
      const digest = sourceHash.digest('hex');
      if (verified !== position || targetHash.digest('hex') !== digest) throw Error('LINUX_SNAPSHOT_DIGEST_MISMATCH');
      manifest.update(source + '\0' + digest + '\0');
    } finally {
      await output?.close();
      await input.close();
    }
  }
  for (let index = 0; index < policy.readRoots.length; index++) {
    const source = policy.readRoots[index],
      target = path.join(view, String(index));
    await copy(source, target);
    bindings.push({ source: target, target: source });
  }
  await chmod(view, 0o555);
  return {
    bindings,
    files,
    bytes,
    sha256: manifest.digest('hex'),
    status: 'UNVALIDATED_NATIVE_RUNTIME',
    limitation: 'Host mutation is detected per copied file; this is not a cryptographic freeze against a hostile host administrator.',
  };
}

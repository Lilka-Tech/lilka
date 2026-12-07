import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
export const MAX_BACKEND_LOG_TAIL_BYTES = 2 * 1024 * 1024;
/** Physical-FULL fixture only, called after confirmed owned process exit. */
export async function archivePhysicalBackendLog({ environment, exitConfirmedProof }) {
  if (exitConfirmedProof?.runId !== environment.runId || exitConfirmedProof.remainingOwned !== 0) throw Error('BACKEND_LOG_ARCHIVE_EXIT_REQUIRED');
  const destination = path.join(environment.paths.artifacts, 'physical-backend-log-tail.bin'),
    metadataPath = path.join(environment.paths.artifacts, 'physical-backend-log-archive.json');
  const save = async (metadata) => {
    await writeFile(metadataPath, JSON.stringify(metadata, null, 2), { flag: 'wx' });
    return metadata;
  };
  let handle;
  try {
    const root = await realpath(environment.paths.data),
      logs = path.join(root, 'logs'),
      file = path.join(logs, 'lilka-server.log');
    if ((await realpath(logs)) !== logs) throw Error('BACKEND_LOG_ARCHIVE_SYMLINK');
    const prior = await lstat(file);
    if (!prior.isFile() || prior.isSymbolicLink()) throw Error('BACKEND_LOG_ARCHIVE_NOT_REGULAR');
    handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    const stat = await handle.stat();
    if (stat.ino !== prior.ino || stat.dev !== prior.dev || !stat.isFile()) throw Error('BACKEND_LOG_ARCHIVE_IDENTITY_CHANGED');
    const offset = Math.max(0, stat.size - MAX_BACKEND_LOG_TAIL_BYTES),
      buffer = Buffer.alloc(Math.min(stat.size, MAX_BACKEND_LOG_TAIL_BYTES));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset),
      tail = buffer.subarray(0, bytesRead),
      after = await handle.stat();
    if (after.size !== stat.size || after.ino !== stat.ino) throw Error('BACKEND_LOG_ARCHIVE_CHANGED_AFTER_EXIT');
    await writeFile(destination, tail, { flag: 'wx' });
    return await save({
      status: 'available',
      scope: 'private-physical-full-fixture-backend-log-only',
      file: 'physical-backend-log-tail.bin',
      sourceBytes: stat.size,
      offset,
      archivedBytes: bytesRead,
      maxReadBytes: MAX_BACKEND_LOG_TAIL_BYTES,
      truncated: offset > 0,
      sha256: createHash('sha256').update(tail).digest('hex'),
      inode: stat.ino,
      device: stat.dev,
    });
  } catch (error) {
    if (error.code === 'ENOENT')
      return await save({ status: 'unavailable', reason: 'backend-log-not-created', prelaunchPossible: !!exitConfirmedProof.prelaunchNoSupervisor });
    throw error;
  } finally {
    await handle?.close();
  }
}

import { createHash } from 'node:crypto';
import { lstat, open, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Read-only actual backend log observer. It never injects a fault or changes app state. */
export function createStorageErrorObserver({ environment, timeoutMs = 20000, pollMs = 20 }) {
  const file = path.join(environment.paths.data, 'logs', 'lilka-server.log');
  async function regular() {
    const stat = await lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw Error('STORAGE_ERROR_LOG_NOT_REGULAR');
    const root = await realpath(environment.paths.data),
      actual = await realpath(file),
      relative = path.relative(root, actual);
    if (relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) throw Error('STORAGE_ERROR_LOG_NOT_PRIVATE');
    return stat;
  }
  return {
    async mark() {
      const stat = await regular();
      return { offset: stat.size, inode: stat.ino, device: stat.dev, observedAtUtc: new Date().toISOString() };
    },
    async waitForStorageFull({ conversationId, identities = [], after, signal }) {
      const expected = [conversationId, ...identities];
      if (
        !expected.length ||
        expected.some((value) => typeof value !== 'string' || !uuid.test(value)) ||
        !Number.isSafeInteger(after?.offset) ||
        after.offset < 0
      )
        throw Error('STORAGE_ERROR_OBSERVER_SCOPE_INVALID');
      const deadline = performance.now() + timeoutMs,
        decoder = new StringDecoder('utf8');
      let offset = after.offset,
        consumed = 0,
        carry = '';
      const inspect = async (line) => {
        const matched = expected.filter((value) => line.includes(value));
        if (!line.includes('SQLITE_FULL') || !matched.length) return undefined;
        const digest = createHash('sha256').update(line).digest('hex');
        const observedAtUtc = new Date().toISOString();
        const result = {
          code: 'SQLITE_FULL',
          conversationId,
          lineDigest: digest,
          observedAt: observedAtUtc,
          sqliteEnumValue: 13,
          sqliteEnumValueIsObservedErrno: false,
          source: 'actual-application-backend-log',
          correlatedIdentities: matched,
          correlation: 'same-log-record',
          observedAtUtc,
          lineDigestSha256: digest,
          logBytesReadSinceMark: consumed,
          originalRecordBytes: Buffer.byteLength(line),
          evidence: 'physical-storage-full-log.json',
        };
        const bounded = Buffer.byteLength(line) <= 262144 ? line : undefined;
        if (bounded === undefined) throw Error('STORAGE_ERROR_LOG_RECORD_TOO_LARGE');
        await writeFile(path.join(environment.paths.artifacts, result.evidence), JSON.stringify({ ...result, record: bounded }, null, 2));
        return result;
      };
      while (performance.now() < deadline) {
        signal?.throwIfAborted();
        const stat = await regular();
        if (stat.ino !== after.inode || stat.dev !== after.device || stat.size < offset) throw Error('STORAGE_ERROR_LOG_ROTATED_AFTER_MARK');
        if (stat.size > offset) {
          const handle = await open(file, 'r');
          try {
            while (offset < stat.size) {
              signal?.throwIfAborted();
              const buffer = Buffer.alloc(Math.min(65536, stat.size - offset));
              const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
              if (!bytesRead) break;
              offset += bytesRead;
              consumed += bytesRead;
              if (consumed > 32 * 1024 * 1024) throw Error('STORAGE_ERROR_LOG_READ_BUDGET');
              carry += decoder.write(buffer.subarray(0, bytesRead));
              const lines = carry.split('\n');
              carry = lines.pop() ?? '';
              for (const line of lines) {
                const found = await inspect(line);
                if (found) return found;
              }
              if (Buffer.byteLength(carry) > 262144) throw Error('STORAGE_ERROR_LOG_RECORD_TOO_LARGE');
            }
          } finally {
            await handle.close();
          }
        }
        await new Promise((resolve) => setTimeout(resolve, pollMs));
      }
      throw Error('ACTUAL_CORRELATED_SQLITE_FULL_NOT_OBSERVED');
    },
  };
}

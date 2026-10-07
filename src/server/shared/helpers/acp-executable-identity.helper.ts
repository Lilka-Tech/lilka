import { createHash } from 'node:crypto';
import { closeSync, existsSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

export const ISOLATED_KIRO_AGENT_NAME = 'lilka-memory-evaluation';
export const ISOLATED_ACP_POLICY_VERSION = 'macos-owned-publication-agent-v1';

/** Freeze the configured executable and the exact packaged isolated ACP executor. */
export function isolatedAcpExecutableFingerprint(command: string): {
  configuredPath: string;
  configuredSha256: string;
  effectivePath: string;
  effectiveSha256: string;
  isolationPolicy: string;
} {
  const configuredPath = resolveExecutable(command);
  const effectiveCandidate = basename(configuredPath) === 'kiro-cli' ? join(dirname(configuredPath), 'kiro-cli-chat') : configuredPath;
  if (!existsSync(effectiveCandidate)) throw new Error('Isolated ACP executable unavailable');
  const stat = lstatSync(effectiveCandidate);
  if (stat.isSymbolicLink() || !stat.isFile() || (stat.mode & 0o111) === 0 || (stat.mode & 0o022) !== 0)
    throw new Error('Isolated ACP executable must be a protected executable file');
  const effectivePath = realpathSync(effectiveCandidate);
  return {
    configuredPath,
    configuredSha256: digest(configuredPath),
    effectivePath,
    effectiveSha256: digest(effectivePath),
    isolationPolicy: ISOLATED_ACP_POLICY_VERSION,
  };
}

const fingerprintCache = new Map<string, { identity: string; sha256: string }>();
function digest(path: string): string {
  const before = lstatSync(path, { bigint: true });
  if (before.size > 2n * 1024n * 1024n * 1024n) throw new Error('Isolated ACP executable exceeds size limit');
  const identity = [before.dev, before.ino, before.size, before.mtimeNs, before.ctimeNs, before.mode].join(':');
  const cached = fingerprintCache.get(path);
  if (cached?.identity === identity) return cached.sha256;
  const hash = createHash('sha256'),
    buffer = Buffer.allocUnsafe(1024 * 1024),
    fd = openSync(path, 'r');
  try {
    let count: number;
    for (;;) {
      count = readSync(fd, buffer, 0, buffer.length, null);
      if (count === 0) break;
      hash.update(buffer.subarray(0, count));
    }
  } finally {
    closeSync(fd);
  }
  const after = lstatSync(path, { bigint: true });
  if ([after.dev, after.ino, after.size, after.mtimeNs, after.ctimeNs, after.mode].join(':') !== identity)
    throw new Error('Isolated ACP executable changed while fingerprinting');
  const sha256 = hash.digest('hex');
  if (fingerprintCache.size >= 16) fingerprintCache.clear();
  fingerprintCache.set(path, { identity, sha256 });
  return sha256;
}

function resolveExecutable(command: string): string {
  if (command.includes('/')) return realpathSync(resolve(command));
  for (const directory of (process.env.PATH ?? '/usr/bin:/bin').split(':')) {
    const candidate = join(directory, command);
    if (existsSync(candidate)) return realpathSync(candidate);
  }
  throw new Error('Isolated ACP executable unavailable');
}

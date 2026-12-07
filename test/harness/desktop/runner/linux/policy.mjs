import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
export const LINUX_LIMITS = Object.freeze({
  maxReadRoots: 16,
  maxFiles: 300000,
  maxBytes: 2 * 1024 ** 3,
  maxFileBytes: 128 * 1024 ** 2,
  maxArgvBytes: 65536,
  maxArgc: 256,
  maxLogBytes: 4 * 1024 ** 2,
});
export const SYSTEM_READ_ROOTS = Object.freeze([
  '/usr/bin',
  '/usr/sbin',
  '/usr/lib',
  '/usr/lib64',
  '/bin',
  '/sbin',
  '/lib',
  '/lib64',
  '/usr/share/zoneinfo',
  '/usr/share/fonts',
  '/usr/share/fontconfig',
  '/usr/share/mime',
  '/usr/share/icu',
]);
export function inside(root, target) {
  return target === root || target.startsWith(root + path.sep);
}
export function hiddenEnvironment(name) {
  return name === '.env' || name.startsWith('.env.');
}
export async function buildLinuxPolicy({ root, readRoots, command, cwd }) {
  const writable = await realpath(root);
  const info = await stat(writable);
  if (!info.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0) throw Error('LINUX_PRIVATE_ROOT_REQUIRED');
  if (!Array.isArray(readRoots) || readRoots.length < 1 || readRoots.length > LINUX_LIMITS.maxReadRoots) throw Error('LINUX_READ_ROOT_LIMIT');
  const reads = [];
  for (const candidate of readRoots) {
    if (typeof candidate !== 'string' || candidate.split(path.sep).some(hiddenEnvironment)) throw Error('LINUX_ENV_READ_ROOT');
    if (!path.isAbsolute(candidate)) throw Error('LINUX_READ_ROOT_ABSOLUTE');
    const resolved = await realpath(candidate);
    if (resolved.split(path.sep).some(hiddenEnvironment)) throw Error('LINUX_ENV_READ_ROOT');
    if (resolved === '/' || inside(resolved, writable) || inside(writable, resolved)) throw Error('LINUX_READ_WRITE_ALIAS');
    if (!reads.some((r) => inside(r, resolved))) reads.push(resolved);
  }
  if (
    !Array.isArray(command) ||
    !command.length ||
    command.length > LINUX_LIMITS.maxArgc ||
    command.some((arg) => typeof arg !== 'string' || arg.includes('\0')) ||
    Buffer.byteLength(command.join('\0')) > LINUX_LIMITS.maxArgvBytes
  )
    throw Error('LINUX_ARGV_LIMIT');
  const executable = await realpath(command[0]);
  if (!path.isAbsolute(command[0]) || !(await stat(executable)).isFile()) throw Error('LINUX_EXECUTABLE_INVALID');
  const work = await realpath(cwd);
  if (![writable, ...reads, ...SYSTEM_READ_ROOTS].some((r) => inside(r, work))) throw Error('LINUX_CWD_OUTSIDE_POLICY');
  if (![...reads, ...SYSTEM_READ_ROOTS].some((r) => inside(r, executable))) throw Error('LINUX_EXECUTABLE_OUTSIDE_READ_ROOTS');
  return {
    version: 1,
    platform: 'linux',
    status: 'UNVALIDATED_NATIVE_RUNTIME',
    root: writable,
    readRoots: reads,
    command: [executable, ...command.slice(1)],
    cwd: work,
    limits: LINUX_LIMITS,
    network: 'private-loopback-no-veth-no-default-route',
    credentialIsolation: 'allowlisted environment and private root filesystem; no claim against a malicious host administrator or kernel',
    normalDesktopSandbox: 'unvalidated; namespace-creating syscalls denied after bootstrap',
  };
}

export function linuxNamespaceCleanupAllowed({ launched, closed, namespaceInode, remaining }) {
  return !launched || Boolean(closed && typeof namespaceInode === 'string' && namespaceInode.length && Array.isArray(remaining) && remaining.length === 0);
}

export function linuxProcessObservationError(code) {
  if (code === 'ENOENT' || code === 'ESRCH') return;
  throw Error('LINUX_PROCESS_OBSERVATION_UNKNOWN:' + String(code ?? 'untyped'));
}

export function linuxProcessHasUid(status, uid) {
  const ownership = status.match(/^Uid:\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)$/m);
  if (!ownership || !Number.isSafeInteger(uid) || uid < 0) throw Error('LINUX_PROCESS_UID_UNKNOWN');
  return ownership.slice(1).some((value) => Number(value) === uid);
}

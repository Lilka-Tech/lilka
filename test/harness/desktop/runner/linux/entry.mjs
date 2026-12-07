import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, readlink, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarnessEnvironment } from '../environment.mjs';
import {
  buildLinuxPolicy,
  inside,
  LINUX_LIMITS,
  linuxNamespaceCleanupAllowed,
  linuxProcessHasUid,
  linuxProcessObservationError,
  SYSTEM_READ_ROOTS,
} from './policy.mjs';
import { createLinuxReadView } from './read-view.mjs';

async function namespaceProcesses(inode) {
  const names = await readdir('/proc');
  if (names.length > 65536) throw Error('LINUX_PROCESS_OBSERVATION_LIMIT');
  const rows = [];
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const status = await readFile(`/proc/${name}/status`, 'utf8');
      if (!linuxProcessHasUid(status, process.getuid())) continue;
      if ((await readlink(`/proc/${name}/ns/pid`)) !== inode) continue;
      const rss = status.match(/^VmRSS:\s+(\d+) kB$/m);
      if (!rss && !/^State:\s+Z/m.test(status)) throw Error('LINUX_PROCESS_RSS_UNKNOWN');
      rows.push({ pid: Number(name), rssKiB: rss ? Number(rss[1]) : 0 });
    } catch (error) {
      linuxProcessObservationError(error.code);
    }
  }
  return rows;
}
const directory = path.dirname(fileURLToPath(import.meta.url));
async function writableTree(root) {
  const info = await lstat(root);
  if (info.isDirectory()) {
    await chmod(root, 0o700);
    for (const name of await readdir(root)) await writableTree(path.join(root, name));
  }
}
export async function runLinuxIsolated({ readRoots, command, cwd, selftest = false, timeoutMs = 120000 } = {}) {
  if (process.platform !== 'linux') throw Error('UNSUPPORTED:UNVALIDATED_NATIVE_RUNTIME: native Linux user/mount/net/PID namespaces required');
  if (process.getuid?.() === 0 || process.getuid?.() !== process.geteuid?.()) throw Error('LINUX_ROOTLESS_USER_REQUIRED');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 1800000) throw Error('LINUX_DEADLINE_INVALID');
  const environment = await createHarnessEnvironment(),
    support = await realpath(await mkdtemp(path.join(tmpdir(), 'lilka-linux-support-')));
  const report = { status: 'UNVALIDATED_NATIVE_RUNTIME', productSupport: 'not-integrated-with-H01-supervisor', artifacts: environment.paths.artifacts };
  let sentinel,
    child,
    closed = false,
    namespacePid,
    namespaceInode,
    cleanupSafe = true;
  try {
    const rootfs = path.join(support, 'rootfs');
    await mkdir(rootfs, { mode: 0o700 });
    const executable = await realpath(process.execPath),
      roots = [...(readRoots ?? [])];
    if (selftest) {
      roots.push(directory);
      command = [executable, path.join(directory, 'selftest.mjs')];
      cwd = directory;
    }
    if (!SYSTEM_READ_ROOTS.some((root) => inside(root, executable)) && !roots.some((root) => inside(root, executable))) roots.push(executable);
    const env = { ...environment.env };
    for (const key of ['DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'MAC_CHROMIUM_TMPDIR']) delete env[key];
    env.XDG_RUNTIME_DIR = environment.paths.tmp;
    if (selftest) {
      const probe = path.join(support, 'probe-source');
      await mkdir(probe, { mode: 0o700 });
      const plain = path.join(probe, 'read.txt'),
        secret = path.join(support, 'host-secret.txt');
      await writeFile(plain, 'SYNTHETIC_READONLY');
      await writeFile(path.join(probe, '.env'), 'SYNTHETIC_ENV_DENIED');
      await writeFile(secret, 'SYNTHETIC_HOST_SECRET');
      roots.push(probe);
      env.LILKA_LINUX_PROBE_SECRET = secret;
      env.LILKA_LINUX_PROBE_ENV = path.join(probe, '.env');
      env.LILKA_LINUX_PROBE_READ = plain;
      env.LILKA_LINUX_PROBE_SHA256 = createHash('sha256').update('SYNTHETIC_READONLY').digest('hex');
      env.LILKA_LINUX_PROBE_UNIX = path.join(support, 'host-sentinel.sock');
      let connections = 0;
      sentinel = createServer((socket) => {
        connections++;
        socket.destroy();
      });
      await new Promise((resolve, reject) => {
        sentinel.once('error', reject);
        sentinel.listen(env.LILKA_LINUX_PROBE_UNIX, resolve);
      });
      report.hostUnixConnections = () => connections;
    }
    const policy = await buildLinuxPolicy({ root: environment.root, readRoots: roots, command, cwd }),
      view = await createLinuxReadView(policy, support);
    const launcher = path.join(support, 'linux-harness-launcher'),
      source = fileURLToPath(new URL('../../fixtures/native/linux-harness-launcher.c', import.meta.url));
    execFileSync('/usr/bin/cc', ['-O2', '-Wall', '-Wextra', source, '-o', launcher], {
      env: { PATH: '/usr/bin:/bin', HOME: environment.paths.home, TMPDIR: environment.paths.tmp },
      timeout: 30000,
      maxBuffer: 1048576,
    });
    const args = [
      policy.root,
      rootfs,
      policy.cwd,
      String(view.bindings.length),
      ...view.bindings.flatMap((binding) => [binding.source, binding.target]),
      '--',
      ...policy.command,
    ];
    let outputBytes = 0,
      stderr = '',
      exceeded = false;
    cleanupSafe = false;
    child = spawn(launcher, args, { env, cwd: environment.root, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let escalation;
    const escalate = () => {
      if (!escalation)
        escalation = setTimeout(() => {
          if (!closed && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
        }, 5000);
    };
    const terminate = () => {
      if (!closed && child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
        escalate();
      }
    };
    const interrupt = () => terminate();
    process.once('SIGINT', interrupt);
    process.once('SIGTERM', interrupt);
    let observing;
    let observerFailure;
    const observer = setInterval(() => {
      if (observing || closed || !namespaceInode) return;
      observing = namespaceProcesses(namespaceInode)
        .then((rows) => {
          if (rows.length > 32 || rows.reduce((sum, row) => sum + row.rssKiB, 0) > 2048 * 1024) {
            exceeded = true;
            terminate();
          }
        })
        .catch((error) => {
          observerFailure = String(error);
          exceeded = true;
          terminate();
        })
        .finally(() => {
          observing = undefined;
        });
    }, 250);
    const timer = setTimeout(() => {
      exceeded = true;
      terminate();
    }, timeoutMs);
    const collect = (chunk, isError) => {
      outputBytes += chunk.length;
      if (outputBytes > LINUX_LIMITS.maxLogBytes) {
        exceeded = true;
        terminate();
        escalate();
        return;
      }
      if (isError) {
        stderr += chunk.toString('utf8');
        const match = stderr.match(/(?:^|\n)LILKA_LINUX_NAMESPACE_PID=(\d+)\n/);
        if (match && !namespacePid) {
          namespacePid = Number(match[1]);
          try {
            namespaceInode = execFileSync('/usr/bin/readlink', [`/proc/${namespacePid}/ns/pid`], { encoding: 'utf8', timeout: 1000 }).trim();
          } catch {
            /* Missing identity prevents native acceptance below. */
          }
        }
      }
    };
    child.stdout.on('data', (chunk) => collect(chunk, false));
    child.stderr.on('data', (chunk) => collect(chunk, true));
    let exit;
    try {
      exit = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code, signal) => {
          closed = true;
          resolve({ code, signal });
        });
      });
    } finally {
      clearTimeout(timer);
      clearTimeout(escalation);
      clearInterval(observer);
      if (observing) await observing;
      process.removeListener('SIGINT', interrupt);
      process.removeListener('SIGTERM', interrupt);
    }
    const remaining = namespaceInode ? (await namespaceProcesses(namespaceInode)).map((row) => row.pid) : [];
    cleanupSafe = linuxNamespaceCleanupAllowed({ launched: true, closed, namespaceInode, remaining });
    Object.assign(report, {
      exit,
      namespacePid,
      namespaceInode,
      remainingNamespacePids: remaining,
      outputBytes,
      observerFailure,
      stderr,
      readView: { files: view.files, bytes: view.bytes, sha256: view.sha256 },
      policy,
      hostUnixConnections: report.hostUnixConnections?.() ?? null,
    });
    if (selftest && exit.code === 0 && !exceeded && namespaceInode && remaining.length === 0) {
      report.nativeSelftest = JSON.parse(await readFile(path.join(environment.paths.data, 'linux-native-selftest.json'), 'utf8'));
      if (report.hostUnixConnections !== 0) throw Error('LINUX_HOST_UNIX_CONNECTED');
      report.nativeProbe = 'passed-specific-runtime-only';
    }
    await writeFile(path.join(environment.paths.artifacts, 'linux-isolation.json'), JSON.stringify(report, null, 2));
    if (exit.code !== 0 || exceeded || !namespaceInode || remaining.length) throw Error('LINUX_ISOLATION_NATIVE_GATE_FAILED:' + environment.paths.artifacts);
    return report;
  } catch (error) {
    report.failure = String(error);
    await writeFile(path.join(environment.paths.artifacts, 'linux-isolation.json'), JSON.stringify(report, null, 2));
    throw error;
  } finally {
    if (child && !closed && child.pid) {
      child.kill('SIGKILL');
      await new Promise((resolve) => child.once('close', resolve));
      closed = true;
    }
    if (child && !child.pid) cleanupSafe = true;
    if (child?.pid && namespaceInode) {
      try {
        cleanupSafe = linuxNamespaceCleanupAllowed({ launched: true, closed, namespaceInode, remaining: await namespaceProcesses(namespaceInode) });
      } catch {
        cleanupSafe = false;
      }
    }
    if (sentinel) await new Promise((resolve) => sentinel.close(resolve));
    report.cleanup = cleanupSafe
      ? { status: 'owned-exit-and-observed-empty-or-not-launched' }
      : {
          status: 'unverified-preserved',
          root: environment.root,
          support,
          reason: 'Namespace identity/zero ownership not verified; readonly snapshots remain unchanged',
        };
    await writeFile(path.join(environment.paths.artifacts, 'linux-isolation.json'), JSON.stringify(report, null, 2));
    if (cleanupSafe) {
      await writableTree(support);
      await rm(support, { recursive: true, force: true });
      await environment.cleanup({ preserveArtifacts: true });
    }
  }
}
if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length !== 1 || args[0] !== '--selftest')
    throw Error('Usage: bun entry.mjs --selftest; programmatic runLinuxIsolated requires explicit readRoots/command/cwd');
  const report = await runLinuxIsolated({ selftest: true });
  console.log(JSON.stringify({ status: report.status, nativeProbe: report.nativeProbe, artifacts: report.artifacts }));
}

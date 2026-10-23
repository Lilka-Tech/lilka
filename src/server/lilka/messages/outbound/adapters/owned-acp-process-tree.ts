import { type ChildProcess, execFileSync } from 'node:child_process';

import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

let verifiedInspector: string | undefined;
function inspectorPath() {
  const candidate = process.env.LILKA_HARNESS_PROCESS_INSPECTOR_PATH;
  if (!candidate) return '/bin/ps';
  if (verifiedInspector === candidate) return candidate;
  const data = process.env.LILKA_DATA_DIR;
  const digest = process.env.LILKA_HARNESS_PROCESS_INSPECTOR_SHA256;
  if (process.platform !== 'darwin' || !process.env.LILKA_HARNESS_RUN_ID || !data || !digest || !/^[a-f0-9]{64}$/.test(digest))
    throw Error('ACP_PROCESS_INSPECTOR_OVERRIDE_INVALID');
  const stat = lstatSync(candidate);
  const relative = path.relative(realpathSync(data), realpathSync(candidate));
  if (
    stat.isSymbolicLink() ||
    !stat.isFile() ||
    (stat.mode & 0o6077) !== 0 ||
    stat.uid !== process.getuid?.() ||
    relative.startsWith('..') ||
    path.isAbsolute(relative) ||
    createHash('sha256').update(readFileSync(candidate)).digest('hex') !== digest
  )
    throw Error('ACP_PROCESS_INSPECTOR_OVERRIDE_INVALID');
  verifiedInspector = candidate;
  return candidate;
}

type ProcessIdentity = { pid: number; ppid: number; pgid: number; started: string; state: string };
let cachedRows: ProcessIdentity[] = [];
let cachedAt = -Infinity;
function table(fresh = false): ProcessIdentity[] {
  if (!fresh && performance.now() - cachedAt < 100) return cachedRows;
  const output = execFileSync(inspectorPath(), ['-axo', 'pid=,ppid=,pgid=,lstart=,stat='], { encoding: 'utf8', timeout: 2000, maxBuffer: 4 * 1024 * 1024 });
  cachedRows = output.split('\n').flatMap((line) => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.{24})\s+(\S+)$/);
    return match ? [{ pid: +match[1], ppid: +match[2], pgid: +match[3], started: match[4], state: match[5] }] : [];
  });
  cachedAt = performance.now();
  return cachedRows;
}
const trackers = new Set<OwnedAcpProcessTree>();
let scanTimer: ReturnType<typeof setInterval> | undefined;
function startMonitoring() {
  if (scanTimer) return;
  // One shared process-table observation per second, not one subprocess per ACP session.
  scanTimer = setInterval(() => {
    let rows: ProcessIdentity[];
    try {
      rows = table(true);
    } catch {
      return;
    }
    for (const tracker of trackers) tracker.observe(rows);
  }, 1000);
  scanTimer.unref();
}

/** Ownership comes from our exclusive POSIX group plus descendants observed while their parent is owned. */
export class OwnedAcpProcessTree {
  private readonly identities = new Map<number, ProcessIdentity>();
  private groupRetired = false;
  private disposed = false;
  readonly pgid: number;
  private readonly rootStarted?: string;
  constructor(private readonly child: ChildProcess) {
    if (process.platform === 'win32' || !child.pid) throw new Error('POSIX ACP process group required');
    this.pgid = child.pid;
    const rows = table(true);
    const root = rows.find((row) => row.pid === child.pid);
    const parent = rows.find((row) => row.pid === process.pid);
    this.rootStarted = root?.started;
    if (this.pgid === parent?.pgid || (root && root.pgid !== root.pid)) throw new Error('ACP exclusive process group ownership not verified');
    if (!root && !rows.some((row) => row.pgid === this.pgid)) {
      this.groupRetired = true;
      this.disposed = true;
      return;
    }
    if (root) this.identities.set(root.pid, root);
    this.observe(rows);
    trackers.add(this);
    startMonitoring();
  }
  observe(rows: ProcessIdentity[]) {
    if (this.disposed) return;
    const current = new Map(rows.map((row) => [row.pid, row]));
    const leader = current.get(this.pgid);
    if (leader && this.rootStarted && leader.started !== this.rootStarted) this.groupRetired = true;
    for (const [pid, identity] of this.identities) if (current.get(pid)?.started !== identity.started) this.identities.delete(pid);
    const hasGroup = rows.some((row) => row.pgid === this.pgid);
    if (!hasGroup) this.groupRetired = true;
    // A process group can outlive its leader. Once empty it can never be reacquired by numeric PID.
    if (!this.groupRetired) for (const row of rows) if (row.pgid === this.pgid) this.identities.set(row.pid, row);
    let progress = true;
    while (progress) {
      progress = false;
      for (const row of rows) {
        if (this.identities.get(row.pid)?.started === row.started) continue;
        const parent = this.identities.get(row.ppid);
        if (parent && current.get(parent.pid)?.started === parent.started) {
          this.identities.set(row.pid, row);
          progress = true;
        }
      }
    }
  }
  snapshot() {
    const rows = table();
    this.observe(rows);
    return rows.filter((row) => this.identities.get(row.pid)?.started === row.started && !row.state.startsWith('Z'));
  }
  signal(signal: NodeJS.Signals): void {
    const rows = table(true);
    this.observe(rows);
    const live = rows.filter((row) => this.identities.get(row.pid)?.started === row.started && !row.state.startsWith('Z'));
    // Never signal the app's inherited group or any PID whose start identity changed.
    if (live.some((row) => row.pid === this.child.pid)) this.child.kill(signal);
    if (!this.groupRetired && live.some((row) => row.pgid === this.pgid && row.pid !== this.child.pid)) {
      try {
        process.kill(-this.pgid, signal);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
      }
    }
    for (const row of live.filter((value) => value.pgid !== this.pgid)) {
      const current = rows.find((value) => value.pid === row.pid);
      if (current?.started !== row.started) continue;
      try {
        process.kill(row.pid, signal);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
      }
    }
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.identities.clear();
    trackers.delete(this);
    if (!trackers.size) {
      clearInterval(scanTimer);
      scanTimer = undefined;
    }
  }
}

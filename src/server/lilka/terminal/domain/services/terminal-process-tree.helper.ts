import { execFile } from 'node:child_process';
import { basename } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type RawProcessRow = {
  pid: number;
  ppid: number;
  state: string;
  command: string;
  args: string;
};

export type TerminalSessionProcess = {
  pid: number;
  ppid: number;
  command: string;
  args: string;
  state: string;
  depth: number;
};

/**
 * Parses `ps -axo pid=,ppid=,stat=,comm=` and `ps -axo pid=,args=` output into process rows.
 * Splitting `args` separately avoids ambiguity when executable paths contain spaces.
 */
export function parsePsProcessSnapshot(metaStdout: string, argsStdout: string): RawProcessRow[] {
  const argsByPid = new Map<number, string>();
  for (const rawLine of argsStdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^(\d+)\s+(.*)$/.exec(line);
    if (!match) continue;
    const pid = Number.parseInt(match[1], 10);
    if (Number.isFinite(pid)) argsByPid.set(pid, match[2].trim());
  }

  const rows: RawProcessRow[] = [];
  for (const rawLine of metaStdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (!match) continue;
    const pid = Number.parseInt(match[1], 10);
    const ppid = Number.parseInt(match[2], 10);
    if (!Number.isFinite(pid) || !Number.isFinite(ppid)) continue;
    const state = match[3];
    const rawCommand = match[4].trim();
    const command = basename(rawCommand) || rawCommand;
    const args = argsByPid.get(pid) ?? rawCommand;
    rows.push({ pid, ppid, state, command, args });
  }
  return rows;
}

/**
 * Collects all live descendant processes spawned under `rootPid` in depth-first tree order.
 */
export function collectDescendantProcesses(rootPid: number, rows: readonly RawProcessRow[], maxDepth = 6): TerminalSessionProcess[] {
  if (!Number.isFinite(rootPid) || rootPid <= 0) return [];
  const childrenByParent = new Map<number, RawProcessRow[]>();
  for (const row of rows) {
    if (row.pid === row.ppid) continue;
    const bucket = childrenByParent.get(row.ppid);
    if (bucket) bucket.push(row);
    else childrenByParent.set(row.ppid, [row]);
  }
  for (const bucket of childrenByParent.values()) {
    bucket.sort((left, right) => left.pid - right.pid);
  }

  const visited = new Set<number>([rootPid]);
  const result: TerminalSessionProcess[] = [];

  const visit = (parentPid: number, depth: number) => {
    if (depth > maxDepth) return;
    const children = childrenByParent.get(parentPid);
    if (!children?.length) return;
    for (const child of children) {
      if (visited.has(child.pid)) continue;
      visited.add(child.pid);
      result.push({
        pid: child.pid,
        ppid: child.ppid,
        command: child.command,
        args: child.args,
        state: child.state,
        depth,
      });
      visit(child.pid, depth + 1);
    }
  };

  visit(rootPid, 0);
  return result;
}

export async function inspectDescendantProcesses(rootPid: number): Promise<TerminalSessionProcess[]> {
  if (process.platform === 'win32' || !Number.isFinite(rootPid) || rootPid <= 0) return [];
  try {
    const [metaResult, argsResult] = await Promise.all([
      execFileAsync('ps', ['-axo', 'pid=,ppid=,stat=,comm='], { timeout: 2_000, maxBuffer: 4 * 1024 * 1024 }),
      execFileAsync('ps', ['-axo', 'pid=,args='], { timeout: 2_000, maxBuffer: 4 * 1024 * 1024 }),
    ]);
    const rows = parsePsProcessSnapshot(metaResult.stdout, argsResult.stdout);
    return collectDescendantProcesses(rootPid, rows);
  } catch {
    return [];
  }
}

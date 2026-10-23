import type { ChildProcess } from 'node:child_process';
import type { OwnedAcpProcessTree } from './owned-acp-process-tree';

export interface AcpTerminationOptions {
  graceMs?: number;
  killWaitMs?: number;
  isolatedProcessGroup?: boolean;
  ownedTree?: OwnedAcpProcessTree;
}

/** Await the actual direct-child exit; child.killed means a signal was sent only. */
export function terminateAcpProcess(
  child: ChildProcess,
  { graceMs = 1000, killWaitMs = 2000, isolatedProcessGroup = false, ownedTree }: AcpTerminationOptions = {},
): Promise<void> {
  if (![graceMs, killWaitMs].every((value) => Number.isFinite(value) && value >= 0) || killWaitMs === 0)
    return Promise.reject(new Error('ACP termination requires finite nonnegative grace and positive kill wait'));
  if (ownedTree) return terminateOwnedTree(child, ownedTree, { graceMs, killWaitMs, isolatedProcessGroup });
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    let exitTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(graceTimer);
      clearTimeout(exitTimer);
      child.removeListener('exit', exited);
      if (error) reject(error);
      else resolve();
    };
    const exited = () => finish();
    const armExitDeadline = () => {
      exitTimer = setTimeout(() => finish(new Error(`ACP process ${child.pid} exit not confirmed after SIGKILL`)), killWaitMs);
    };
    const signal = (value: NodeJS.Signals) => {
      if (isolatedProcessGroup && child.pid && process.platform !== 'win32') process.kill(-child.pid, value);
      else child.kill(value);
    };
    const escalate = () => {
      if (settled) return;
      try {
        signal('SIGKILL');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
          finish(error as Error);
          return;
        }
      }
      // ESRCH is not a substitute for receiving the child's exit notification.
      if (!settled) armExitDeadline();
    };
    child.once('exit', exited);
    if (isolatedProcessGroup) {
      escalate();
      return;
    }
    try {
      signal('SIGTERM');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
        finish(error as Error);
        return;
      }
    }
    if (!settled) graceTimer = setTimeout(escalate, graceMs);
  });
}

async function terminateOwnedTree(
  child: ChildProcess,
  tree: OwnedAcpProcessTree,
  options: Required<Pick<AcpTerminationOptions, 'graceMs' | 'killWaitMs' | 'isolatedProcessGroup'>>,
): Promise<void> {
  const exited = () => child.pid === undefined || child.exitCode !== null || child.signalCode !== null;
  const complete = () => exited() && tree.snapshot().length === 0;
  if (complete()) {
    tree.dispose();
    return;
  }
  tree.signal(options.isolatedProcessGroup ? 'SIGKILL' : 'SIGTERM');
  const graceDeadline = performance.now() + (options.isolatedProcessGroup ? 0 : options.graceMs);
  while (performance.now() < graceDeadline) {
    if (complete()) {
      tree.dispose();
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (!complete()) tree.signal('SIGKILL');
  const deadline = performance.now() + options.killWaitMs;
  while (performance.now() < deadline) {
    if (complete()) {
      tree.dispose();
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const remaining = tree.snapshot();
  if (!exited() || remaining.length) throw new Error(`ACP owned process exit not confirmed: ${remaining.map((row) => row.pid).join(',') || child.pid}`);
  tree.dispose();
}

import { execFileSync } from 'node:child_process';

/**
 * Playwright's `webServer` config spawns the chat/code/agency E2E dev
 * servers as plain child processes and relies on the `playwright test`
 * process shutting down cleanly (normal exit or SIGTERM/SIGINT) to tear them
 * down. If that process tree is instead killed abruptly (SIGKILL, a crash,
 * or an agent/CI harness that force-kills the orchestrator without giving it
 * a chance to run its own teardown), this dev server keeps running
 * indefinitely — silently holding its port and burning CPU/memory until
 * someone notices and kills it by hand.
 *
 * Note that our *immediate* parent is usually an intermediate `bun run
 * <script>`/`sh -c` wrapper. When the real orchestrator higher up the tree
 * (playwright/npm) is killed, that wrapper itself gets reparented to
 * launchd/init but keeps running — it never dies, so a naive "is my direct
 * parent still alive" check never fires. Instead, we snapshot every pid in
 * our ancestor chain once at startup and periodically verify all of them
 * still exist; if any one of them is gone, the tree above us has collapsed
 * and we shut ourselves down too.
 */
export function exitWhenOrphaned(intervalMs = 5_000): void {
  const ancestorPids = captureAncestorChain();
  if (ancestorPids.length === 0) return;

  const timer = setInterval(() => {
    const missing = ancestorPids.find((pid) => !isProcessAlive(pid));
    if (missing !== undefined) {
      console.error(`[e2e-server] ancestor process ${missing} is gone; shutting down orphaned dev server.`);
      process.exit(1);
    }
  }, intervalMs);
  timer.unref();
}

function captureAncestorChain(maxDepth = 12): number[] {
  const chain: number[] = [];
  let pid = process.ppid;
  for (let i = 0; i < maxDepth && pid > 1; i++) {
    chain.push(pid);
    const parent = readParentPid(pid);
    if (parent === null) break;
    pid = parent;
  }
  return chain;
}

function readParentPid(pid: number): number | null {
  try {
    const output = execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }).trim();
    const parsed = Number.parseInt(output, 10);
    return Number.isNaN(parsed) ? null : parsed;
  } catch {
    return null;
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

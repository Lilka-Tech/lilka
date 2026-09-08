import { setTimeout } from 'node:timers/promises';

/** Read-only liveness probe. Never signal a possibly reused PID destructively.
 * This verifies the direct child only, not its descendants. */
export async function verifyMemoryProcessExit(pid: number, timeoutMs = 1000): Promise<void> {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('Memory process identity unavailable');
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') return;
      throw new Error('Memory process exit could not be verified');
    }
    if (performance.now() >= deadline) throw new Error('Memory process is still running after close');
    await setTimeout(Math.min(25, Math.max(1, deadline - performance.now())));
  }
}
